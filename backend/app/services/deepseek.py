"""DeepSeek 官方 Chat Completions 上游客户端：请求构造与流式解析（不依赖数据库）。"""

import json
from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Any

import httpx


@dataclass
class UpstreamEvent:
    """上游流中的单个事件。

    kind 取值：reasoning / content / search / annotations / tool_calls / finish / usage / error
    """

    kind: str
    data: Any


def build_payload(messages: list[dict], *, model: str, thinking: bool, search: bool) -> dict:
    payload: dict[str, Any] = {
        "model": model,
        "messages": messages,
        "stream": True,
        "thinking": {"type": "enabled" if thinking else "disabled"},
    }
    if search:
        payload["tools"] = [{"type": "deepseek_web_search"}]
    return payload


def parse_chunk(chunk: dict) -> list[UpstreamEvent]:
    """把上游一个 SSE data JSON 对象转换为零个或多个事件。"""
    if "error" in chunk:
        error = chunk.get("error") or {}
        message = error.get("message") if isinstance(error, dict) else None
        return [UpstreamEvent("error", {"message": message or "DeepSeek 接口错误"})]

    events: list[UpstreamEvent] = []
    choices = chunk.get("choices") or []
    if choices:
        choice = choices[0] or {}
        delta = choice.get("delta") or {}
        if delta.get("reasoning_content"):
            events.append(UpstreamEvent("reasoning", {"delta": delta["reasoning_content"]}))
        if delta.get("content"):
            events.append(UpstreamEvent("content", {"delta": delta["content"]}))
        if choice.get("server_tool_event"):
            events.append(UpstreamEvent("search", choice["server_tool_event"]))
        if delta.get("annotations"):
            events.append(UpstreamEvent("annotations", delta["annotations"]))
        if delta.get("server_tool_calls"):
            events.append(UpstreamEvent("tool_calls", delta["server_tool_calls"]))
        if choice.get("finish_reason"):
            events.append(UpstreamEvent("finish", {"finish_reason": choice["finish_reason"]}))
    if chunk.get("usage"):
        events.append(UpstreamEvent("usage", chunk["usage"]))
    return events


def map_http_error(status: int, body: str) -> str:
    """把上游 HTTP 错误映射为中文提示。"""
    if status == 401:
        return "DeepSeek API Key 无效"
    if status == 402:
        return "DeepSeek 账户余额不足"
    if status == 429:
        return "请求过于频繁，请稍后重试"
    try:
        payload = json.loads(body)
        message = payload.get("error", {}).get("message")
        if message:
            return f"DeepSeek 接口错误：{message}"
    except (ValueError, AttributeError):
        pass
    return f"DeepSeek 接口错误（HTTP {status}）"


async def stream_chat(
    payload: dict,
    *,
    api_key: str,
    base_url: str,
    transport: httpx.AsyncBaseTransport | None = None,
) -> AsyncIterator[UpstreamEvent]:
    """向上游发起流式请求并逐个产出事件。"""
    url = f"{base_url.rstrip('/')}/chat/completions"
    headers = {"Authorization": f"Bearer {api_key}"}
    timeout = httpx.Timeout(300.0, connect=10.0)
    async with httpx.AsyncClient(timeout=timeout, transport=transport) as client:
        async with client.stream("POST", url, json=payload, headers=headers) as resp:
            if resp.status_code != 200:
                body = (await resp.aread()).decode("utf-8", errors="replace")
                yield UpstreamEvent("error", {"message": map_http_error(resp.status_code, body)})
                return
            async for line in resp.aiter_lines():
                if not line or not line.startswith("data:"):
                    continue
                data = line[len("data:"):].strip()
                if data == "[DONE]":
                    break
                try:
                    chunk = json.loads(data)
                except ValueError:
                    continue
                for event in parse_chunk(chunk):
                    yield event
                    if event.kind == "error":
                        return
