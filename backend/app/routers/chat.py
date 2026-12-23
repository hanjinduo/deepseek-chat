import asyncio
from collections.abc import AsyncIterator

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.deps import get_current_user
from app.models import Conversation, Message, User, utcnow
from app.routers.conversations import get_owned_conversation
from app.schemas import ChatRequest
from app.services import deepseek
from app.services.sse import format_sse

router = APIRouter(tags=["chat"])

DEFAULT_TITLE = "新对话"
AUTO_TITLE_LIMIT = 30


def _citation_items(raw) -> list[dict]:
    """把上游 url_citation 列表展平为前端使用的扁平结构。"""
    items: list[dict] = []
    if not isinstance(raw, list):
        return items
    for entry in raw:
        if not isinstance(entry, dict) or entry.get("type") != "url_citation":
            continue
        citation = entry.get("url_citation")
        if not isinstance(citation, dict):
            continue
        items.append(
            {
                "url": citation.get("url"),
                "title": citation.get("title"),
                "start_index": citation.get("start_index"),
                "end_index": citation.get("end_index"),
            }
        )
    return items


def _history_from_messages(messages: list[Message]) -> list[dict]:
    """按数据库记录重建发往上游的历史消息。"""
    history: list[dict] = []
    for msg in messages:
        if msg.role == "user":
            history.append({"role": "user", "content": msg.content})
            continue
        item: dict = {"role": "assistant", "content": msg.content}
        if msg.reasoning_content:
            item["reasoning_content"] = msg.reasoning_content
        if msg.server_tool_calls:
            item["server_tool_calls"] = msg.server_tool_calls
        history.append(item)
    return history


async def build_event_stream(
    db: Session, user: User, conversation: Conversation, request: ChatRequest
) -> AsyncIterator[str]:
    """保存用户消息、调用上游并转发为 SSE 事件，最后落库助手消息。"""
    # 1. 保存用户消息并处理自动标题/会话模型
    now = utcnow()
    user_message = Message(conversation_id=conversation.id, role="user", content=request.content)
    db.add(user_message)
    db.flush()
    if conversation.title == DEFAULT_TITLE:
        conversation.title = request.content.strip()[:AUTO_TITLE_LIMIT]
    conversation.model = request.model
    conversation.updated_at = now
    db.commit()

    meta = {
        "conversation_id": conversation.id,
        "user_message_id": user_message.id,
        "title": conversation.title,
    }

    # 2. 重建历史并构造上游请求
    stored = (
        db.query(Message)
        .filter(Message.conversation_id == conversation.id)
        .order_by(Message.id.asc())
        .all()
    )
    history = _history_from_messages(stored)
    payload = deepseek.build_payload(
        history, model=request.model, thinking=request.thinking, search=request.search
    )

    content_parts: list[str] = []
    reasoning_parts: list[str] = []
    annotations: list[dict] = []
    server_tool_calls = None
    finish_reason: str | None = None
    usage: dict | None = None

    def save_assistant(status: str) -> Message | None:
        # 流式过程中会话可能已被其他请求删除，此时跳过落库
        exists = db.query(Conversation.id).filter(Conversation.id == conversation.id).first()
        if exists is None:
            return None
        message = Message(
            conversation_id=conversation.id,
            role="assistant",
            content="".join(content_parts),
            reasoning_content="".join(reasoning_parts) or None,
            annotations=annotations or None,
            server_tool_calls=server_tool_calls,
            model=request.model,
            thinking=request.thinking,
            search=request.search,
            finish_reason=status,
        )
        db.add(message)
        conversation.updated_at = utcnow()
        db.commit()
        db.refresh(message)
        return message

    try:
        yield format_sse("meta", meta)
        async for event in deepseek.stream_chat(
            payload, api_key=settings.deepseek_api_key, base_url=settings.deepseek_base_url
        ):
            if event.kind == "reasoning":
                reasoning_parts.append(event.data["delta"])
                yield format_sse("reasoning", event.data)
            elif event.kind == "content":
                content_parts.append(event.data["delta"])
                yield format_sse("content", event.data)
            elif event.kind == "search":
                yield format_sse("search", event.data)
            elif event.kind == "annotations":
                annotations = _citation_items(event.data)
                yield format_sse("annotations", {"items": annotations})
            elif event.kind == "tool_calls":
                server_tool_calls = event.data
            elif event.kind == "finish":
                finish_reason = event.data.get("finish_reason")
            elif event.kind == "usage":
                usage = event.data
            elif event.kind == "error":
                if content_parts or reasoning_parts:
                    save_assistant("error")
                yield format_sse("error", event.data)
                return

        saved = save_assistant(finish_reason or "stop")
        if saved is None:
            yield format_sse("error", {"message": "会话已被删除"})
            return
        yield format_sse(
            "done",
            {
                "message_id": saved.id,
                "finish_reason": finish_reason or "stop",
                "usage": usage or {},
            },
        )
    except (asyncio.CancelledError, GeneratorExit):
        if content_parts or reasoning_parts:
            save_assistant("cancelled")
        raise
    except Exception:
        if content_parts or reasoning_parts:
            try:
                save_assistant("error")
            except Exception:
                db.rollback()
        yield format_sse("error", {"message": "服务异常，请稍后重试"})


@router.post("/api/chat")
async def chat(
    request: ChatRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    if request.search and request.model != "deepseek-flash":
        raise HTTPException(status_code=400, detail="联网搜索仅支持 Flash 模型")
    conversation = get_owned_conversation(request.conversation_id, current_user, db)
    return StreamingResponse(
        build_event_stream(db, current_user, conversation, request),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive",
        },
    )
