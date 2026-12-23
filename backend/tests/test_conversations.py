from datetime import datetime

from app.database import SessionLocal
from app.models import Conversation, Message


def test_create_conversation_defaults(client, auth_headers):
    headers = auth_headers()
    resp = client.post("/api/conversations", headers=headers, json={})
    assert resp.status_code == 201
    body = resp.json()
    assert body["title"] == "新对话"
    assert body["model"] == "deepseek-flash"
    assert client.post("/api/conversations", headers=headers, json={"model": "gpt-4"}).status_code == 422


def test_list_conversations_ordered_by_updated_at_desc(client, auth_headers):
    headers = auth_headers()
    a = client.post("/api/conversations", headers=headers, json={}).json()
    b = client.post("/api/conversations", headers=headers, json={}).json()
    with SessionLocal() as db:
        db.query(Conversation).filter_by(id=a["id"]).update({"updated_at": datetime(2026, 1, 2)})
        db.query(Conversation).filter_by(id=b["id"]).update({"updated_at": datetime(2026, 1, 1)})
        db.commit()
    ids = [c["id"] for c in client.get("/api/conversations", headers=headers).json()]
    assert ids == [a["id"], b["id"]]


def test_rename_conversation_and_validation(client, auth_headers):
    headers = auth_headers()
    cid = client.post("/api/conversations", headers=headers, json={}).json()["id"]
    resp = client.patch(f"/api/conversations/{cid}", headers=headers, json={"title": "  新标题  "})
    assert resp.status_code == 200
    assert resp.json()["title"] == "新标题"
    assert client.patch(f"/api/conversations/{cid}", headers=headers, json={"title": "   "}).status_code == 422
    assert client.patch(f"/api/conversations/{cid}", headers=headers, json={"title": "x" * 101}).status_code == 422


def test_list_messages_and_delete_cascades(client, auth_headers):
    headers = auth_headers()
    cid = client.post("/api/conversations", headers=headers, json={}).json()["id"]
    with SessionLocal() as db:
        db.add(Message(conversation_id=cid, role="user", content="你好"))
        db.add(Message(conversation_id=cid, role="assistant", content="**回答**", model="deepseek-flash"))
        db.commit()
    msgs = client.get(f"/api/conversations/{cid}/messages", headers=headers).json()
    assert [m["role"] for m in msgs] == ["user", "assistant"]
    assert msgs[1]["content"] == "**回答**"
    assert client.delete(f"/api/conversations/{cid}", headers=headers).status_code == 204
    assert client.get(f"/api/conversations/{cid}/messages", headers=headers).status_code == 404
    with SessionLocal() as db:
        assert db.query(Message).filter_by(conversation_id=cid).count() == 0


def test_user_cannot_access_other_users_conversation(client, auth_headers):
    alice = auth_headers("alice")
    bob = auth_headers("bob")
    cid = client.post("/api/conversations", headers=alice, json={}).json()["id"]
    assert client.get(f"/api/conversations/{cid}/messages", headers=bob).status_code == 404
    assert client.patch(f"/api/conversations/{cid}", headers=bob, json={"title": "hack"}).status_code == 404
    assert client.delete(f"/api/conversations/{cid}", headers=bob).status_code == 404
    assert client.get("/api/conversations", headers=bob).json() == []
    assert len(client.get("/api/conversations", headers=alice).json()) == 1
