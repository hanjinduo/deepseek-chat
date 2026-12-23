import json

from app.database import SessionLocal
from app.models import Conversation, Message
from app.services.deepseek import UpstreamEvent


def parse_sse(text: str) -> list[tuple[str, dict]]:
    events: list[tuple[str, dict]] = []
    for block in text.strip().split("\n\n"):
        if not block.strip():
            continue
        event = "message"
        data = None
        for line in block.splitlines():
            if line.startswith("event: "):
                event = line[len("event: "):]
            elif line.startswith("data: "):
                data = json.loads(line[len("data: "):])
        if data is not None:
            events.append((event, data))
    return events


def install_fake_stream(monkeypatch, events, captured):
    async def fake_stream(payload, *, api_key, base_url, transport=None):
        captured["payload"] = payload
        for ev in events:
            yield ev

    monkeypatch.setattr("app.routers.chat.deepseek.stream_chat", fake_stream)


def _events_success():
    return [
        UpstreamEvent("search", {"type": "call_started", "step": 0, "call": {"id": "c1", "action": {"type": "search", "queries": ["天气"]}}}),
        UpstreamEvent("reasoning", {"delta": "先想一下"}),
        UpstreamEvent("content", {"delta": "你好，"}),
        UpstreamEvent("content", {"delta": "世界"}),
        UpstreamEvent("annotations", [{"type": "url_citation", "url_citation": {"url": "https://a.com", "title": "A", "start_index": 0, "end_index": 2}}]),
        UpstreamEvent("tool_calls", [{"index": 0, "reasoning_content": "", "calls": []}]),
        UpstreamEvent("finish", {"finish_reason": "stop"}),
        UpstreamEvent("usage", {"total_tokens": 9}),
    ]


def test_chat_streams_events_and_persists_messages(client, auth_headers, monkeypatch):
    captured = {}
    install_fake_stream(monkeypatch, _events_success(), captured)
    headers = auth_headers()
    cid = client.post("/api/conversations", headers=headers, json={}).json()["id"]
    resp = client.post("/api/chat", headers=headers, json={
        "conversation_id": cid, "content": "  " + "这是一个很长的问题" * 10, "model": "deepseek-flash",
        "thinking": True, "search": True,
    })
    assert resp.status_code == 200
    assert resp.headers["x-accel-buffering"] == "no"
    events = parse_sse(resp.text)
    assert [e[0] for e in events] == ["meta", "search", "reasoning", "content", "content", "annotations", "done"]
    assert events[0][1]["title"] == ("这是一个很长的问题" * 10)[:30]
    assert events[-1][1]["message_id"] > 0
    assert events[-1][1]["usage"] == {"total_tokens": 9}
    assert captured["payload"]["thinking"] == {"type": "enabled"}
    assert captured["payload"]["tools"] == [{"type": "deepseek_web_search"}]
    with SessionLocal() as db:
        msgs = db.query(Message).filter_by(conversation_id=cid).order_by(Message.id).all()
        assert [m.role for m in msgs] == ["user", "assistant"]
        assert msgs[0].content == ("这是一个很长的问题" * 10)
        assert msgs[1].content == "你好，世界"
        assert msgs[1].reasoning_content == "先想一下"
        assert msgs[1].annotations == [{"url": "https://a.com", "title": "A", "start_index": 0, "end_index": 2}]
        assert msgs[1].server_tool_calls == [{"index": 0, "reasoning_content": "", "calls": []}]
        assert msgs[1].finish_reason == "stop"
        assert msgs[1].thinking is True and msgs[1].search is True
        assert db.get(Conversation, cid).title == ("这是一个很长的问题" * 10)[:30]


def test_chat_builds_history_with_reasoning_and_tool_calls(client, auth_headers, monkeypatch):
    captured = {}
    install_fake_stream(monkeypatch, [UpstreamEvent("content", {"delta": "ok"}),
                                       UpstreamEvent("finish", {"finish_reason": "stop"})], captured)
    headers = auth_headers()
    cid = client.post("/api/conversations", headers=headers, json={}).json()["id"]
    with SessionLocal() as db:
        db.add(Message(conversation_id=cid, role="user", content="第一问"))
        db.add(Message(conversation_id=cid, role="assistant", content="第一答",
                       reasoning_content="旧思考", server_tool_calls=[{"index": 0, "calls": []}],
                       model="deepseek-flash"))
        db.commit()
    client.post("/api/chat", headers=headers, json={"conversation_id": cid, "content": "第二问",
                                                    "model": "deepseek-flash", "thinking": False, "search": False})
    msgs = captured["payload"]["messages"]
    assert [m["role"] for m in msgs] == ["user", "assistant", "user"]
    assert msgs[1]["reasoning_content"] == "旧思考"
    assert msgs[1]["server_tool_calls"] == [{"index": 0, "calls": []}]
    assert msgs[2]["content"] == "第二问"
    assert captured["payload"]["thinking"] == {"type": "disabled"}
    assert "tools" not in captured["payload"]


def test_chat_search_with_v4_pro_returns_400(client, auth_headers, monkeypatch):
    captured = {}
    install_fake_stream(monkeypatch, [], captured)
    headers = auth_headers()
    cid = client.post("/api/conversations", headers=headers, json={}).json()["id"]
    resp = client.post("/api/chat", headers=headers, json={"conversation_id": cid, "content": "hi",
                                                          "model": "deepseek-v4-pro", "search": True})
    assert resp.status_code == 400
    assert resp.json() == {"detail": "联网搜索仅支持 Flash 模型"}
    assert "payload" not in captured


def test_chat_rejects_empty_content_and_foreign_conversation(client, auth_headers, monkeypatch):
    install_fake_stream(monkeypatch, [], {})
    alice, bob = auth_headers("alice"), auth_headers("bob")
    cid = client.post("/api/conversations", headers=alice, json={}).json()["id"]
    body = {"conversation_id": cid, "content": "   ", "model": "deepseek-flash"}
    assert client.post("/api/chat", headers=alice, json=body).status_code == 422
    body["content"] = "hi"
    assert client.post("/api/chat", headers=bob, json=body).status_code == 404


def test_chat_upstream_error_saves_no_empty_assistant(client, auth_headers, monkeypatch):
    install_fake_stream(monkeypatch, [UpstreamEvent("error", {"message": "DeepSeek API Key 无效"})], {})
    headers = auth_headers()
    cid = client.post("/api/conversations", headers=headers, json={}).json()["id"]
    resp = client.post("/api/chat", headers=headers, json={"conversation_id": cid, "content": "hi", "model": "deepseek-flash"})
    events = parse_sse(resp.text)
    assert events[-1][0] == "error"
    assert events[-1][1] == {"message": "DeepSeek API Key 无效"}
    with SessionLocal() as db:
        roles = [m.role for m in db.query(Message).filter_by(conversation_id=cid).all()]
        assert roles == ["user"]


def test_chat_partial_then_error_saves_partial(client, auth_headers, monkeypatch):
    events_in = [UpstreamEvent("content", {"delta": "部分回答"}),
                 UpstreamEvent("error", {"message": "连接中断"})]
    install_fake_stream(monkeypatch, events_in, {})
    headers = auth_headers()
    cid = client.post("/api/conversations", headers=headers, json={}).json()["id"]
    resp = client.post("/api/chat", headers=headers, json={"conversation_id": cid, "content": "hi", "model": "deepseek-flash"})
    assert parse_sse(resp.text)[-1][0] == "error"
    with SessionLocal() as db:
        msg = db.query(Message).filter_by(conversation_id=cid, role="assistant").one()
        assert msg.content == "部分回答"
        assert msg.finish_reason == "error"


def test_chat_client_disconnect_saves_partial_cancelled(client, auth_headers, monkeypatch):
    import asyncio
    from app.models import User
    from app.routers.chat import build_event_stream
    from app.schemas import ChatRequest

    install_fake_stream(monkeypatch, _events_success(), {})
    headers = auth_headers()
    cid = client.post("/api/conversations", headers=headers, json={}).json()["id"]

    async def drive():
        db = SessionLocal()
        user = db.query(User).filter_by(username="alice").one()
        conv = db.get(Conversation, cid)
        req = ChatRequest(conversation_id=cid, content="你好", model="deepseek-flash")
        gen = build_event_stream(db, user, conv, req)
        await gen.__anext__()          # meta
        await gen.__anext__()          # search
        await gen.__anext__()          # reasoning
        await gen.__anext__()          # 第一个 content（挂起在 yield）
        await gen.aclose()
        db.close()

    asyncio.run(drive())
    with SessionLocal() as db:
        msg = db.query(Message).filter_by(conversation_id=cid, role="assistant").one()
        assert msg.content == "你好，"
        assert msg.finish_reason == "cancelled"


def test_chat_conversation_deleted_mid_stream_emits_error_without_crash(client, auth_headers, monkeypatch):
    import asyncio
    from app.models import User
    from app.routers.chat import build_event_stream
    from app.schemas import ChatRequest

    install_fake_stream(monkeypatch, [UpstreamEvent("content", {"delta": "部分"}),
                                       UpstreamEvent("finish", {"finish_reason": "stop"})], {})
    headers = auth_headers()
    cid = client.post("/api/conversations", headers=headers, json={}).json()["id"]

    async def drive():
        db = SessionLocal()
        user = db.query(User).filter_by(username="alice").one()
        conv = db.get(Conversation, cid)
        req = ChatRequest(conversation_id=cid, content="hi", model="deepseek-flash")
        gen = build_event_stream(db, user, conv, req)
        chunks = [await gen.__anext__()]  # meta
        # 模拟流过程中会话被另一个请求删除
        other = SessionLocal()
        other.query(Message).filter_by(conversation_id=cid).delete()
        other.query(Conversation).filter_by(id=cid).delete()
        other.commit()
        other.close()
        async for chunk in gen:
            chunks.append(chunk)
        db.close()
        return chunks

    chunks = asyncio.run(drive())
    assert any("会话已被删除" in chunk for chunk in chunks)
    with SessionLocal() as db:
        assert db.get(Conversation, cid) is None
        assert db.query(Message).filter_by(conversation_id=cid).count() == 0
