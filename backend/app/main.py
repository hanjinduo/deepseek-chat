import time
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app import models  # noqa: F401  确保建表前所有模型已注册到 Base.metadata
from app.database import Base, engine
from app.routers import auth, chat, conversations


def create_tables_with_retry() -> None:
    """启动时建表；数据库尚未就绪时最多重试 5 次。"""
    last_error: Exception | None = None
    for _ in range(5):
        try:
            Base.metadata.create_all(bind=engine)
            return
        except Exception as exc:  # noqa: BLE001
            last_error = exc
            time.sleep(2)
    if last_error is not None:
        raise last_error


@asynccontextmanager
async def lifespan(app: FastAPI):
    create_tables_with_retry()
    yield


app = FastAPI(title="DeepSeek Chat API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://localhost:8080"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(conversations.router)
app.include_router(chat.router)



@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
