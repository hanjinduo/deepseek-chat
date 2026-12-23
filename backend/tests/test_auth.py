import pytest

from app.database import SessionLocal
from app.models import User


def test_register_returns_token_and_hashes_password(client):
    resp = client.post("/api/auth/register", json={"username": "alice", "password": "secret123"})
    assert resp.status_code == 201
    body = resp.json()
    assert body["token_type"] == "bearer"
    assert body["user"]["username"] == "alice"
    assert body["access_token"]
    with SessionLocal() as db:
        user = db.query(User).filter_by(username="alice").one()
        assert user.password_hash != "secret123"
        assert user.password_hash.startswith("$2")


def test_register_duplicate_username_returns_409(client):
    client.post("/api/auth/register", json={"username": "alice", "password": "secret123"})
    resp = client.post("/api/auth/register", json={"username": "alice", "password": "secret123"})
    assert resp.status_code == 409
    assert resp.json() == {"detail": "用户名已存在"}


@pytest.mark.parametrize("payload", [
    {"username": "ab", "password": "secret123"},
    {"username": "bad name", "password": "secret123"},
    {"username": "alice", "password": "123"},
])
def test_register_invalid_input_returns_422(client, payload):
    assert client.post("/api/auth/register", json=payload).status_code == 422


def test_register_password_over_72_bytes_returns_422(client):
    resp = client.post("/api/auth/register", json={"username": "alice", "password": "密" * 30})
    assert resp.status_code == 422


def test_login_and_me(client, auth_headers):
    headers = auth_headers()
    me = client.get("/api/auth/me", headers=headers)
    assert me.status_code == 200
    assert me.json()["username"] == "alice"
    login = client.post("/api/auth/login", json={"username": "alice", "password": "secret123"})
    assert login.status_code == 200
    assert login.json()["user"]["username"] == "alice"


def test_login_wrong_password_returns_401(client, auth_headers):
    auth_headers()
    resp = client.post("/api/auth/login", json={"username": "alice", "password": "wrongpass"})
    assert resp.status_code == 401
    assert resp.json() == {"detail": "用户名或密码错误"}


def test_me_requires_token(client):
    assert client.get("/api/auth/me").status_code == 401
    assert client.get("/api/auth/me", headers={"Authorization": "Bearer bad"}).status_code == 401
