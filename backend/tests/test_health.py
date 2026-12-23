from sqlalchemy import inspect

from app.database import engine


def test_health(client):
    resp = client.get("/api/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok"}


def test_tables_created():
    names = set(inspect(engine).get_table_names())
    assert {"users", "conversations", "messages"} <= names
