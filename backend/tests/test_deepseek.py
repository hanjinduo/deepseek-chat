import asyncio
import json

import httpx

from app.services.deepseek import (
    UpstreamEvent, build_payload, map_http_error, parse_chunk, stream_chat,
)


def test_build_payload_flags_and_forbidden_params():
    msgs = [{"role": "user", "content": "hi"}]
    off = build_payload(msgs, model="deepseek-flash", thinking=False, search=False)
    assert off == {"model": "deepseek-flash", "messages": msgs, "stream": True, "thinking": {"type": "disabled"}}
    on = build_payload(msgs, model="deepseek-v4-pro", thinking=True, search=True)
    assert on["thinking"] == {"type": "enabled"}
    assert on["tools"] == [{"type": "deepseek_web_search"}]
    for key in ("temperature", "top_p", "tool_choice", "web_search_options"):
        assert key not in on


def test_parse_chunk_deltas_and_search_events():
    evs = parse_chunk({"choices": [{"delta": {"reasoning_content": "思考", "content": "正文"}}]})
    assert evs == [UpstreamEvent("reasoning", {"delta": "思考"}), UpstreamEvent("content", {"delta": "正文"})]
    started = {"type": "call_started", "step": 0, "call": {"id": "c1", "action": {"type": "search", "queries": ["天气"]}}}
    assert parse_chunk({"choices": [{"delta": {}, "server_tool_event": started}]}) == [UpstreamEvent("search", started)]
    assert parse_chunk({"choices": [{"delta": {"content": ""}}]}) == []


def test_parse_chunk_final_annotations_tool_calls_finish_usage():
    ann = [{"type": "url_citation", "url_citation": {"url": "https://a.com", "title": "A", "start_index": 0, "end_index": 2}}]
    calls = [{"index": 0, "reasoning_content": "", "calls": []}]
    chunk = {"choices": [{"delta": {"annotations": ann, "server_tool_calls": calls}, "finish_reason": "stop"}],
             "usage": {"prompt_tokens": 1, "completion_tokens": 2}}
    assert parse_chunk(chunk) == [
        UpstreamEvent("annotations", ann),
        UpstreamEvent("tool_calls", calls),
        UpstreamEvent("finish", {"finish_reason": "stop"}),
        UpstreamEvent("usage", {"prompt_tokens": 1, "completion_tokens": 2}),
    ]


def test_parse_chunk_error():
    assert parse_chunk({"error": {"message": "模型生成失败"}}) == [UpstreamEvent("error", {"message": "模型生成失败"})]


def test_map_http_error():
    assert map_http_error(401, "{}") == "DeepSeek API Key 无效"
    assert map_http_error(402, "{}") == "DeepSeek 账户余额不足"
    assert map_http_error(429, "{}") == "请求过于频繁，请稍后重试"
    assert map_http_error(400, json.dumps({"error": {"message": "bad request"}})) == "DeepSeek 接口错误：bad request"


def _mock_transport(lines: list[str], status: int = 200, captured: dict | None = None):
    def handler(request: httpx.Request) -> httpx.Response:
        if captured is not None:
            captured["url"] = str(request.url)
            captured["auth"] = request.headers.get("authorization")
            captured["json"] = json.loads(request.content)
        body = "".join(line + "\n" for line in lines).encode("utf-8")
        return httpx.Response(status, content=body, headers={"content-type": "text/event-stream"})
    return httpx.MockTransport(handler)


def test_stream_chat_parses_sse_and_sends_expected_request():
    sse = [
        'data: {"choices":[{"delta":{"reasoning_content":"想"}}]}',
        'data: {"choices":[{"delta":{"content":"答"}}]}',
        'data: {"choices":[{"delta":{"content":"案"},"finish_reason":"stop"}],"usage":{"total_tokens":5}}',
        "data: [DONE]",
    ]
    captured = {}
    payload = {"model": "deepseek-flash", "messages": [], "stream": True, "thinking": {"type": "enabled"}}
    async def collect():
        return [ev async for ev in stream_chat(payload, api_key="sk-test", base_url="https://api.deepseek.com",
                                               transport=_mock_transport(sse, captured=captured))]
    events = asyncio.run(collect())
    assert [e.kind for e in events] == ["reasoning", "content", "content", "finish", "usage"]
    assert captured["url"] == "https://api.deepseek.com/chat/completions"
    assert captured["auth"] == "Bearer sk-test"
    assert captured["json"] == payload


def test_stream_chat_non_200_yields_mapped_error():
    body = json.dumps({"error": {"message": "invalid key"}})
    async def collect():
        return [ev async for ev in stream_chat({"model": "deepseek-flash"}, api_key="k",
                                               base_url="https://api.deepseek.com",
                                               transport=_mock_transport([body], status=401))]
    assert asyncio.run(collect()) == [UpstreamEvent("error", {"message": "DeepSeek API Key 无效"})]
