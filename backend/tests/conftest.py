import os
import pathlib
import tempfile

DB_FILE = pathlib.Path(tempfile.gettempdir()) / "deepseek_chat_test.db"
os.environ["DATABASE_URL"] = f"sqlite:///{DB_FILE.as_posix()}"
os.environ.setdefault("JWT_SECRET", "test-secret-0123456789abcdef0123456789abcdef")
os.environ.setdefault("DEEPSEEK_API_KEY", "test-key")

import pytest
from fastapi.testclient import TestClient

from app.database import Base, engine
from app.main import app


@pytest.fixture(autouse=True)
def prepared_db():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    yield


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c


@pytest.fixture
def auth_headers(client):
    def _make(username="alice", password="secret123"):
        resp = client.post("/api/auth/register", json={"username": username, "password": password})
        return {"Authorization": f"Bearer {resp.json()['access_token']}"}
    return _make
