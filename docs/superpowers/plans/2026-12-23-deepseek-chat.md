# DeepSeek 聊天页面 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 交付一个 React + FastAPI + MySQL 的 DeepSeek 聊天页面（登录注册、SSE 流式 Markdown 对话、深度思考、联网搜索、会话管理、Flash/V4 Pro 模型切换），严格走 gitflow 并用 Docker Compose 三容器部署。

**Architecture:** 浏览器访问 nginx（frontend 容器）托管 React SPA，同源 `/api/` 反代到 FastAPI（backend 容器，关闭代理缓冲）；后端用 SQLAlchemy 访问 MySQL（db 容器），用 `httpx` 直连 DeepSeek 官方 `/chat/completions` 并以 SSE 转发给前端。JWT 无状态认证，access token 存 `localStorage`。

**Tech Stack:** React 19 + TypeScript + Vite + Tailwind CSS v4 + react-markdown / remark-gfm / rehype-highlight + react-router-dom + Vitest/RTL；FastAPI + SQLAlchemy 2 + PyMySQL + PyJWT + bcrypt + httpx + pydantic-settings + pytest；MySQL 8.4；nginx；Docker Compose。

**Spec:** `docs/superpowers/specs/2026-12-23-deepseek-chat-design.md`

## Global Constraints

- 分支规则：`main` 禁止本地 checkout、commit、push；`dev` 为集成分支；每个任务从当前 `dev` 切出 `feature/<slug>`，完成后 `--no-ff` 合回 `dev` 并删除 feature 分支。每个任务首尾按此模板执行：
  ```
  # 开始
  git switch dev && git switch -c feature/<slug>
  # 结束（全部测试通过且已提交之后）
  git switch dev && git merge --no-ff feature/<slug> -m "merge: feature/<slug>" && git branch -d feature/<slug>
  ```
- 提交信息用 Conventional Commits（`feat:`/`fix:`/`test:`/`docs:`/`chore:`/`build:`），每次提交只含一个逻辑变更；只 `git add` 明确路径。
- Python 3.12（镜像 `python:3.12-slim`）；Node 22（`node:22-alpine`）；MySQL 8.4，`utf8mb4`。
- 模型 ID 固定为 `deepseek-flash`（界面选项文案 **DeepSeek-V4.1-Flash**）与 `deepseek-v4-pro`（界面选项文案 **DeepSeek-V4-Pro**）；默认模型 `deepseek-flash`。
- 思考/搜索开关默认 `false`；会话默认标题 `新对话`；首条消息自动标题 = 内容去首尾空白后的前 30 个字符。
- 联网搜索仅支持 `deepseek-flash`：`search=true` 且模型非 Flash 后端返回 400 `{"detail": "联网搜索仅支持 Flash 模型"}`；前端打开搜索时若为 V4 Pro 自动切 Flash 并禁用模型下拉。
- 前端视觉风格参照 DeepSeek 官方网页（详见设计文档 §10）：浅灰侧边栏（约 260px，顶部整宽白色圆角描边按钮「+ 新建对话」，选中会话项 `bg-gray-200` 圆角高亮，底部显示用户名 +「退出」）；纯白主区域，对话列居中 `max-w-3xl`；助手消息整宽纯文本无气泡，用户消息右对齐浅蓝气泡（`bg-blue-50 rounded-2xl`）；底部圆角输入卡片（`rounded-2xl` 白底细边框轻阴影），textarea placeholder 固定为「给 DeepSeek 发送消息」，底部一行左侧为 pill 开关按钮「深度思考」「联网搜索」（`<button type="button" aria-pressed={active}>`，选中态蓝字浅蓝底蓝边），右侧为模型 pill 下拉（`<select aria-label="模型">`，选项文案 `DeepSeek-V4.1-Flash` / `DeepSeek-V4-Pro`）与圆形蓝色发送按钮（`aria-label="发送"`，`↑` 图标；生成中变 `aria-label="停止"` 方形图标；输入为空或 streaming 时置灰不可用）。
- 所有 `/api` 接口除注册/登录外都需要 `Authorization: Bearer <token>`；资源不存在或不属于当前用户一律 `404 {"detail": "Not found"}`；JWT HS256、有效期 7 天、`sub` 为用户 id 字符串。
- 统一错误体 `{"detail": "<中文信息>"}`；密码 bcrypt 哈希；`DEEPSEEK_API_KEY` 只在后端环境变量中，永不入库。
- 后端 SSE 事件名与数据：`meta{conversation_id,user_message_id,title}`、`reasoning{delta}`、`content{delta}`、`search{server_tool_event 原样}`、`annotations{items:[{url,title,start_index,end_index}]}`、`done{message_id,finish_reason,usage}`、`error{message}`。
- 后端环境变量：`DEEPSEEK_API_KEY`、`DEEPSEEK_BASE_URL`（默认 `https://api.deepseek.com`）、`JWT_SECRET`、`DATABASE_URL`。compose 数据库变量：`MYSQL_DATABASE=deepseek_chat`、`MYSQL_USER`、`MYSQL_PASSWORD`、`MYSQL_ROOT_PASSWORD`。
- 端口：frontend `8080:80`，backend `8000:8000`，db 仅内部 `3306`。
- 后端测试命令：`cd backend && python -m pytest -q`；前端测试命令：`cd frontend && npm test`（`vitest run`）；前端构建：`cd frontend && npm run build`。
- 文档位置：`docs/superpowers/specs/`、`docs/superpowers/plans/`。

## Review Focus

1. **跨用户越权（IDOR）**：用户 B 访问用户 A 的会话详情/消息/重命名/删除或向 A 的会话发消息，一律 404，不泄露会话是否存在 → Task 5、Task 7 的测试。
2. **上游失败路径**：DeepSeek 返回非 200、流中 `error` chunk 或网络异常时，前端显示错误条且恢复输入可用，后端不落空助手消息、有部分内容时落库已生成部分 → Task 6、Task 7、Task 11 的测试。
3. **客户端中途取消/断开**：用户点"停止"或关闭页面，后端取消上游请求并把已生成的正文/思考落库（`finish_reason="cancelled"`），前端不卡在"生成中" → Task 7、Task 11 的测试。
4. **Markdown 注入 / XSS**：模型回答包含 `<script>`、`<img onerror>` 等原始 HTML 时不渲染、不执行，仅按文本显示；外链带 `target="_blank" rel="noopener noreferrer"` → Task 11 的测试。
5. **联网搜索 + V4 Pro 与搜索失败**：前端开启联网搜索时自动切 Flash 并锁定下拉，后端对 `search=true + v4-pro` 返回 400；上游 `call_completed` 的 `status:"failed"` 时界面显示"搜索失败，已基于模型知识回答" → Task 7、Task 13、Task 14 的测试。

---

### Task 1: 仓库基线、gitflow 保护与 hooks

**Files:**
- Create: `.gitignore`
- Create: `README.md`
- Create: `scripts/hooks/pre-commit`
- Create: `scripts/hooks/pre-push`

**Interfaces:**
- Consumes: 用户已完成的前置操作——GitHub 仓库（public，`main` 已有 README 初始提交，已配置分支保护：Require PR、Do not allow bypassing、禁止 force push、禁止删除）。
- Produces: `dev` 分支存在；hooks 已启用；后续所有任务按 Global Constraints 的分支模板操作。

- [ ] **Step 1: 确认前置并建立 dev 分支**

用户确认 GitHub 仓库 URL 可用后执行（把 `<repo-url>` 换成实际地址）：
```bash
git remote add origin <repo-url>   # 已存在则用 git remote set-url origin <repo-url>
git fetch origin
git switch -c dev origin/main
git switch -c feature/repo-bootstrap
```

- [ ] **Step 2: 写 `.gitignore`**

内容包含：`.env`、`node_modules/`、`dist/`、`__pycache__/`、`*.pyc`、`.venv/`、`.pytest_cache/`、`test_*.db`、`.DS_Store`、`coverage/`、`*.log`。

- [ ] **Step 3: 写 hooks 并验证**

`scripts/hooks/pre-commit`：
```sh
#!/bin/sh
branch="${HOOK_BRANCH:-$(git symbolic-ref --quiet --short HEAD 2>/dev/null || echo detached)}"
if [ "$branch" = "main" ]; then
  echo "禁止在 main 分支提交。请从 dev 切出 feature 分支。" >&2
  exit 1
fi
exit 0
```
`scripts/hooks/pre-push`：
```sh
#!/bin/sh
branch="${HOOK_BRANCH:-$(git symbolic-ref --quiet --short HEAD 2>/dev/null || echo detached)}"
if [ "$branch" = "main" ]; then
  echo "禁止从 main 分支推送。" >&2
  exit 1
fi
while read local_ref local_sha remote_ref remote_sha; do
  if [ "$remote_ref" = "refs/heads/main" ]; then
    echo "禁止向 main 分支推送，请通过 PR 合并。" >&2
    exit 1
  fi
done
exit 0
```
验证（`HOOK_BRANCH` 是 hooks 的测试开关）：
```bash
chmod +x scripts/hooks/pre-commit scripts/hooks/pre-push
HOOK_BRANCH=main sh scripts/hooks/pre-commit; echo $?            # 期望 1
HOOK_BRANCH=feature/x sh scripts/hooks/pre-commit; echo $?       # 期望 0
printf 'refs/heads/dev a refs/heads/main b\n' | sh scripts/hooks/pre-push; echo $?   # 期望 1
printf 'refs/heads/dev a refs/heads/dev b\n' | sh scripts/hooks/pre-push; echo $?    # 期望 0
git config core.hooksPath scripts/hooks
```

- [ ] **Step 4: 写 `README.md` 骨架**

包含：项目名"DeepSeek 聊天页面"、一句话简介、目录结构（`backend/`、`frontend/`、`docs/`、`docker-compose.yml`）、"开发与部署说明（完工后补充）"占位节。

- [ ] **Step 5: 提交并合回 dev**

```bash
git add .gitignore README.md scripts/hooks/pre-commit scripts/hooks/pre-push
git commit -m "chore: bootstrap repo with gitflow hooks and gitignore"
# 按分支模板结束：合并回 dev 并删除 feature/repo-bootstrap
```

---

### Task 2: 提交设计与计划文档

**Files:**
- Track: `docs/superpowers/specs/2026-12-23-deepseek-chat-design.md`（已存在）
- Track: `docs/superpowers/plans/2026-12-23-deepseek-chat.md`（已存在，即本文件）

**Interfaces:**
- Consumes: Task 1 的 `dev` 分支。
- Produces: `dev` 上两个文档可追溯。

- [ ] **Step 1: 建分支并提交**

```bash
git switch -c feature/design-docs
git add docs/superpowers/specs/2026-12-23-deepseek-chat-design.md docs/superpowers/plans/2026-12-23-deepseek-chat.md
git commit -m "docs: add design spec and implementation plan"
# 按分支模板结束：合并回 dev 并删除 feature/design-docs
```

---

### Task 3: 后端项目初始化（配置、数据库、模型、健康检查）

**Files:**
- Create: `backend/requirements.txt`
- Create: `backend/pytest.ini`
- Create: `backend/.env.example`
- Create: `backend/app/__init__.py`
- Create: `backend/app/config.py`
- Create: `backend/app/database.py`
- Create: `backend/app/models.py`
- Create: `backend/app/main.py`
- Create: `backend/tests/conftest.py`
- Create: `backend/tests/test_health.py`

**Interfaces:**
- Consumes: 无（首个后端任务）。
- Produces:
  - `app.config.Settings` / `settings`：字段 `deepseek_api_key: str`、`deepseek_base_url: str = "https://api.deepseek.com"`、`jwt_secret: str`、`database_url: str`、`jwt_expire_days: int = 7`。
  - `app.database`：`engine`、`SessionLocal`、`Base`、`get_db() -> Generator[Session, None, None]`。
  - `app.models`：`utcnow() -> datetime`（naive UTC）、ORM 类 `User`、`Conversation`、`Message`。
  - `app.main.app`（FastAPI 实例，含 `GET /api/health`，CORS 允许 `http://localhost:5173` 与 `http://localhost:8080`，lifespan 启动时建表重试 5 次、间隔 2s）。
  - 测试 fixture：`client`（`TestClient(app)`）、`auth_headers`（见 Task 4 补充；本任务不含）、autouse 的 `prepared_db`（先 drop 再 create 全部表）。

- [ ] **Step 1: 建分支，写失败测试 `backend/tests/conftest.py` 与 `backend/tests/test_health.py`**

`backend/pytest.ini`：
```ini
[pytest]
testpaths = tests
```
`backend/tests/conftest.py`：
```python
import os
import pathlib
import tempfile

DB_FILE = pathlib.Path(tempfile.gettempdir()) / "deepseek_chat_test.db"
os.environ["DATABASE_URL"] = f"sqlite:///{DB_FILE.as_posix()}"
os.environ.setdefault("JWT_SECRET", "test-secret")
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
```
`backend/tests/test_health.py`：
```python
from sqlalchemy import inspect

from app.database import engine


def test_health(client):
    resp = client.get("/api/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok"}


def test_tables_created():
    names = set(inspect(engine).get_table_names())
    assert {"users", "conversations", "messages"} <= names
```

- [ ] **Step 2: 运行测试确认失败**

Run: `cd backend && python -m pytest tests/test_health.py -q`
Expected: FAIL（`ModuleNotFoundError: No module named 'app'` 或导入失败）

- [ ] **Step 3: 实现配置、数据库、模型与应用**

`backend/requirements.txt`：`fastapi`、`uvicorn[standard]`、`sqlalchemy`、`pymysql`、`pydantic-settings`、`PyJWT`、`bcrypt`、`httpx`、`pytest`（安装时锁定为当时最新稳定版）。
`backend/.env.example`：`DEEPSEEK_API_KEY=`、`DEEPSEEK_BASE_URL=https://api.deepseek.com`、`JWT_SECRET=dev-secret-change-me`、`DATABASE_URL=mysql+pymysql://deepseek:deepseek@localhost:3306/deepseek_chat?charset=utf8mb4`。
`app/config.py`：
```python
class Settings(BaseSettings):
    deepseek_api_key: str = ""
    deepseek_base_url: str = "https://api.deepseek.com"
    jwt_secret: str = "dev-secret-change-me"
    database_url: str = "mysql+pymysql://deepseek:deepseek@localhost:3306/deepseek_chat?charset=utf8mb4"
    jwt_expire_days: int = 7
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

settings = Settings()
```
`app/database.py`：`engine = create_engine(settings.database_url, pool_pre_ping=True)`；`SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)`；`class Base(DeclarativeBase): pass`；`get_db` 生成器 yield session 并在 finally close。
`app/models.py`（列与设计文档 §7 完全一致；主键/外键统一用 `IDType = BigInteger().with_variant(Integer, "sqlite")` 以兼容 SQLite 测试）：
- `User`：`id`、`username: String(32) unique`、`password_hash: String(100)`、`created_at: DateTime default=utcnow`；关系 `conversations`（cascade all delete-orphan）。
- `Conversation`：`id`、`user_id` FK users.id ondelete CASCADE、`title: String(100) default="新对话"`、`model: String(32) default="deepseek-flash"`、`created_at`、`updated_at`（default/onupdate 用 `utcnow`，应用层赋值）；`__table_args__ = (Index("ix_conversations_user_updated", "user_id", "updated_at"),)`；关系 `messages`（按 `Message.id` 排序，cascade all delete-orphan）。
- `Message`：`id`、`conversation_id` FK conversations.id ondelete CASCADE + index、`role: String(16)`、`content: Text default=""`、`reasoning_content: Text nullable`、`annotations: JSON nullable`、`server_tool_calls: JSON nullable`、`model: String(32) nullable`、`thinking: Boolean default False`、`search: Boolean default False`、`finish_reason: String(32) nullable`、`created_at`。
- `utcnow() -> datetime` 返回 `datetime.now(timezone.utc).replace(tzinfo=None)`。
`app/main.py`：定义 `create_tables_with_retry()`（最多 5 次，`time.sleep(2)` 间隔，调用 `Base.metadata.create_all(bind=engine)`，全部失败后抛出）；`lifespan` 中调用它；创建 `app`，添加 CORSMiddleware；`@app.get("/api/health")` 返回 `{"status": "ok"}`。

- [ ] **Step 4: 运行测试确认通过**

Run: `cd backend && python -m pytest tests/test_health.py -q`
Expected: `2 passed`

- [ ] **Step 5: 提交并合回 dev**

```bash
git add backend/
git commit -m "feat(backend): scaffold FastAPI app with config, database and models"
# 按分支模板结束：合并回 dev 并删除 feature/backend-init
```

---

### Task 4: 用户认证后端（注册、登录、当前用户）

**Files:**
- Create: `backend/app/security.py`
- Create: `backend/app/deps.py`
- Create: `backend/app/schemas.py`
- Create: `backend/app/routers/__init__.py`
- Create: `backend/app/routers/auth.py`
- Modify: `backend/app/main.py`（`app.include_router(auth.router)`）
- Modify: `backend/tests/conftest.py`（追加 `auth_headers` fixture）
- Create: `backend/tests/test_auth.py`

**Interfaces:**
- Consumes: Task 3 的 `settings`、`Base`、`SessionLocal`、`get_db`、`User`、`app`。
- Produces:
  - `app.security`：`hash_password(password: str) -> str`、`verify_password(password: str, password_hash: str) -> bool`、`create_access_token(user_id: int) -> str`、`decode_access_token(token: str) -> int | None`。
  - `app.deps`：`get_current_user(...) -> User`（依赖 `HTTPBearer(auto_error=False)` 与 `get_db`，缺失/无效/用户不存在 → 401 `{"detail": "未认证"}`）。
  - `app.schemas`：`UserOut(id, username)`、`AuthResponse(access_token, token_type="bearer", user)`、`RegisterRequest(username: str [3..32, pattern `^[A-Za-z0-9_]+$`], password: str [6..72])`、`LoginRequest(username, password)`。
  - `app.routers.auth.router`（prefix `/api/auth`）：`POST /register` 201、`POST /login` 200、`GET /me` 200。
  - `auth_headers(client)` fixture：`_make(username="alice", password="secret123") -> dict[str, str]`，注册并返回 `{"Authorization": "Bearer <token>"}`。

- [ ] **Step 1: 建分支，写失败测试 `backend/tests/test_auth.py`**

```python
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
```

- [ ] **Step 2: 运行确认失败**

Run: `cd backend && python -m pytest tests/test_auth.py -q`
Expected: FAIL（`/api/auth/register` 返回 404）

- [ ] **Step 3: 实现安全工具、依赖与认证路由**

`app/security.py`：bcrypt `hashpw/gensalt`、`checkpw` 实现哈希/校验；`create_access_token`：`jwt.encode({"sub": str(user_id), "exp": utcnow() + timedelta(days=settings.jwt_expire_days)}, settings.jwt_secret, algorithm="HS256")`；`decode_access_token`：`jwt.decode` 捕获 `jwt.PyJWTError` 返回 `None`，`sub` 非数字也返回 `None`。
`app/deps.py`：`credentials = Depends(HTTPBearer(auto_error=False))`，无凭据或 token 无效 → `HTTPException(401, "未认证")`，用户不存在同样 401。
`app/routers/auth.py`：注册查重（409 `用户名已存在`）；登录查用户并 `verify_password`（401 `用户名或密码错误`）；`me` 返回 `UserOut`。
`tests/conftest.py` 追加：
```python
@pytest.fixture
def auth_headers(client):
    def _make(username="alice", password="secret123"):
        resp = client.post("/api/auth/register", json={"username": username, "password": password})
        return {"Authorization": f"Bearer {resp.json()['access_token']}"}
    return _make
```
`app/main.py` 注册 `auth.router`。

- [ ] **Step 4: 运行测试确认通过**

Run: `cd backend && python -m pytest -q`
Expected: 全部 passed

- [ ] **Step 5: 提交并合回 dev**

```bash
git add backend/
git commit -m "feat(backend): add user registration, login and JWT auth"
# 按分支模板结束：合并回 dev 并删除 feature/backend-auth
```

---

### Task 5: 会话管理后端（会话 CRUD 与消息列表）

**Files:**
- Modify: `backend/app/schemas.py`（追加会话/消息 schema）
- Create: `backend/app/routers/conversations.py`
- Modify: `backend/app/main.py`（注册路由）
- Create: `backend/tests/test_conversations.py`

**Interfaces:**
- Consumes: Task 3、4 的 `User`、`Conversation`、`Message`、`get_db`、`get_current_user`、`auth_headers`。
- Produces:
  - `app.schemas`：`ConversationOut(id, title, model, created_at, updated_at)`、`ConversationCreate(model: Literal["deepseek-flash", "deepseek-v4-pro"] = "deepseek-flash")`、`ConversationUpdate(title: str)`（strip 后 1–100 字符，空串 422）、`MessageOut(id, role, content, reasoning_content, annotations, model, thinking, search, created_at)`。
  - `app.routers.conversations.router`（prefix `/api/conversations`）：`GET ""`、`POST ""` 201、`PATCH "/{conversation_id}"`、`DELETE "/{conversation_id}"` 204、`GET "/{conversation_id}/messages"`；内部辅助 `get_owned_conversation(conversation_id: int, user: User, db: Session) -> Conversation`（不存在或非本人 → 404 `{"detail": "Not found"}`）。

- [ ] **Step 1: 建分支，写失败测试 `backend/tests/test_conversations.py`**

```python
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
```

- [ ] **Step 2: 运行确认失败**

Run: `cd backend && python -m pytest tests/test_conversations.py -q`
Expected: FAIL（`/api/conversations` 404）

- [ ] **Step 3: 实现 schema 与会话路由**

所有查询按 `Conversation.id == conversation_id, Conversation.user_id == user.id` 过滤，未命中统一 `HTTPException(404, "Not found")`。`DELETE` 删除会话（ORM 级联删除消息）返回 204。`GET /messages` 按 `Message.id` 升序返回 `MessageOut`（`annotations` 为空时返回 `null`）。`POST` 默认标题 `新对话`，`model` 使用请求值或默认 `deepseek-flash`。`app/main.py` 注册路由。

- [ ] **Step 4: 运行测试确认通过**

Run: `cd backend && python -m pytest -q`
Expected: 全部 passed

- [ ] **Step 5: 提交并合回 dev**

```bash
git add backend/
git commit -m "feat(backend): add conversation CRUD and message listing"
# 按分支模板结束：合并回 dev 并删除 feature/backend-conversations
```

---

### Task 6: DeepSeek 上游客户端（请求构造与流式解析）

**Files:**
- Create: `backend/app/services/__init__.py`
- Create: `backend/app/services/deepseek.py`
- Create: `backend/tests/test_deepseek.py`

**Interfaces:**
- Consumes: 无 DB 依赖；仅 `httpx`、`json`、`dataclasses`、`typing`。
- Produces:
  - `@dataclass class UpstreamEvent: kind: str; data: Any`，`kind ∈ {"reasoning","content","search","annotations","tool_calls","finish","usage","error"}`；`data`：reasoning/content 为 `{"delta": str}`，search 为原始 `server_tool_event` dict，annotations 为原始 `url_citation` 列表，tool_calls 为原始 `server_tool_calls` 列表，finish 为 `{"finish_reason": str}`，usage 为原始 usage dict，error 为 `{"message": str}`。
  - `build_payload(messages: list[dict], *, model: str, thinking: bool, search: bool) -> dict`
  - `parse_chunk(chunk: dict) -> list[UpstreamEvent]`
  - `map_http_error(status: int, body: str) -> str`
  - `async def stream_chat(payload: dict, *, api_key: str, base_url: str, transport: httpx.AsyncBaseTransport | None = None) -> AsyncIterator[UpstreamEvent]`

- [ ] **Step 1: 建分支，写失败测试 `backend/tests/test_deepseek.py`**

```python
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
```

- [ ] **Step 2: 运行确认失败**

Run: `cd backend && python -m pytest tests/test_deepseek.py -q`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现 `app/services/deepseek.py`**

- `build_payload`：返回 `{"model", "messages", "stream": True, "thinking": {"type": "enabled" if thinking else "disabled"}}`，`search` 为真时追加 `"tools": [{"type": "deepseek_web_search"}]`。
- `parse_chunk`：顶层 `error` → 只返回 `[UpstreamEvent("error", {"message": ...})]`；取 `choices[0]`，按顺序产出 reasoning、content、search（`choice.server_tool_event`）、annotations（`delta.annotations`）、tool_calls（`delta.server_tool_calls`）、finish（`choice.finish_reason` 存在时）、usage（`chunk.usage` 存在时）。空 `choices` 的 usage-only chunk 也产出 usage。
- `map_http_error`：401/402/429 固定中文文案；否则 `DeepSeek 接口错误：{body.error.message}`，解析失败时 `DeepSeek 接口错误（HTTP {status}）`。
- `stream_chat`：`httpx.AsyncClient(timeout=httpx.Timeout(300.0, connect=10.0), transport=transport)`；`client.stream("POST", f"{base_url.rstrip('/')}/chat/completions", json=payload, headers={"Authorization": f"Bearer {api_key}"})`；状态非 200 时 `await resp.aread()` 后 yield 映射后的 error 并 return；逐行 `resp.aiter_lines()`，跳过空行与 `data:` 之外的行，`data: [DONE]` 结束，`json.loads` 失败跳过，对每个 chunk 调用 `parse_chunk` yield 事件；遇到 `error` 事件时 yield 后立即 return。

- [ ] **Step 4: 运行测试确认通过**

Run: `cd backend && python -m pytest tests/test_deepseek.py -q`
Expected: 全部 passed

- [ ] **Step 5: 提交并合回 dev**

```bash
git add backend/app/services backend/tests/test_deepseek.py
git commit -m "feat(backend): add DeepSeek streaming client with tests"
# 按分支模板结束：合并回 dev 并删除 feature/backend-deepseek-client
```

---

### Task 7: 聊天 SSE 接口（`POST /api/chat`）

**Files:**
- Create: `backend/app/services/sse.py`
- Modify: `backend/app/schemas.py`（追加 `ChatRequest`）
- Create: `backend/app/routers/chat.py`
- Modify: `backend/app/main.py`（注册路由）
- Create: `backend/tests/test_chat.py`

**Interfaces:**
- Consumes: Task 5 的 `get_owned_conversation`、Task 6 的 `UpstreamEvent`/`build_payload`/`stream_chat`、models、`settings`。
- Produces:
  - `app.services.sse.format_sse(event: str, data: dict) -> str`，格式 `event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n`。
  - `app.schemas.ChatRequest(conversation_id: int, content: str [strip 后 1..32000], model: Literal["deepseek-flash","deepseek-v4-pro"], thinking: bool = False, search: bool = False)`。
  - `app.routers.chat.build_event_stream(db: Session, user: User, conversation: Conversation, request: ChatRequest) -> AsyncIterator[str]`（产出 SSE 字符串：先保存用户消息/自动标题/更新会话 model 与 updated_at，发 `meta`；转发上游事件；结束保存助手消息并发 `done`；错误与取消按约定处理）。
  - `app.routers.chat.router` 的 `POST /api/chat`：校验 `search and model != "deepseek-flash"` → 400 `{"detail": "联网搜索仅支持 Flash 模型"}`；取 `get_owned_conversation`（404）；返回 `StreamingResponse(build_event_stream(...), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no", "Connection": "keep-alive"})`。

- [ ] **Step 1: 建分支，写失败测试 `backend/tests/test_chat.py`**

测试工具（放在 `test_chat.py` 内）：`parse_sse(text) -> list[tuple[str, dict]]` 解析响应文本；`install_fake_stream(monkeypatch, events, captured)` 用 `monkeypatch.setattr("app.routers.chat.deepseek.stream_chat", fake)` 让上游回复固定事件序列并记录传入 payload。

```python
import json

from app.database import SessionLocal
from app.models import Conversation, Message
from app.services.deepseek import UpstreamEvent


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
```

- [ ] **Step 2: 运行确认失败**

Run: `cd backend && python -m pytest tests/test_chat.py -q`
Expected: FAIL（`/api/chat` 404）

- [ ] **Step 3: 实现 SSE 格式化、`ChatRequest` 与 `chat.py`**

实现要点：
- `build_event_stream` 先保存用户消息、自动标题（仅标题为 `新对话` 时设为 `request.content.strip()[:30]`）、把 `conversation.model` 设为 `request.model` 并刷新 `updated_at`，`db.commit()`；yield `format_sse("meta", {"conversation_id": conversation.id, "user_message_id": user_msg.id, "title": conversation.title})`。
- 从 DB 按 `Message.id` 重建历史（此时已含刚保存的用户消息）：用户消息 `{"role": "user", "content": m.content}`；助手消息 `{"role": "assistant", "content": m.content}`，`m.reasoning_content` 非空则加 `"reasoning_content"`，`m.server_tool_calls` 非空则加 `"server_tool_calls"`。
- `payload = deepseek.build_payload(history, model=request.model, thinking=request.thinking, search=request.search)`。
- 循环 `async for ev in deepseek.stream_chat(payload, api_key=settings.deepseek_api_key, base_url=settings.deepseek_base_url)`：
  - `reasoning`/`content` → 累积缓冲区并 yield 同名 SSE 事件；
  - `search` → yield `format_sse("search", ev.data)`；
  - `annotations` → 用 `_citation_items(ev.data)` 展平为 `[{url, title, start_index, end_index}]`，`yield format_sse("annotations", {"items": items})`；
  - `tool_calls` → 保存原始列表；
  - `finish` → 记录 `finish_reason`；`usage` → 记录 `usage`；
  - `error` → 若已有 content 或 reasoning 则保存助手消息（`finish_reason="error"`），yield `format_sse("error", ev.data)`，return。
- 正常结束：保存助手消息（`annotations` 存展平后的 items、`server_tool_calls` 原样、`finish_reason` 默认 `"stop"`、`thinking`/`search`/`model` 记录）并 commit，yield `format_sse("done", {"message_id": msg.id, "finish_reason": finish_reason, "usage": usage or {}})`。
- `except (asyncio.CancelledError, GeneratorExit)`：若已有 content/reasoning 保存助手消息且 `finish_reason="cancelled"`；`raise`。
- `except Exception`：若有部分内容保存（`finish_reason="error"`）；yield `format_sse("error", {"message": "服务异常，请稍后重试"})`。
- 所有保存通过 `db.add`/`db.commit`；`_citation_items` 忽略结构不符的项。

- [ ] **Step 4: 运行测试确认通过**

Run: `cd backend && python -m pytest -q`
Expected: 全部 passed

- [ ] **Step 5: 提交并合回 dev**

```bash
git add backend/
git commit -m "feat(backend): add SSE chat endpoint with history and persistence"
# 按分支模板结束：合并回 dev 并删除 feature/backend-chat-sse
```

---

### Task 8: 前端项目初始化（Vite + React + TS + Tailwind + Vitest）

**Files:**
- Create: `frontend/`（Vite react-ts 模板：`package.json`、`package-lock.json`、`vite.config.ts`、`tsconfig*.json`、`index.html`）
- Create: `frontend/src/main.tsx`、`frontend/src/App.tsx`、`frontend/src/index.css`
- Create: `frontend/src/test/setup.ts`
- Create: `frontend/src/App.test.tsx`

**Interfaces:**
- Consumes: 无（首个前端任务）。
- Produces: 可运行的 Vite 工程；`vite.config.ts` 含 `server.proxy["/api"] = "http://localhost:8000"` 与 vitest 配置（`environment: "jsdom"`、`setupFiles: "./src/test/setup.ts"`、`globals: true`）；`App` 导出默认组件（仅含 `<Routes>`，由 `main.tsx`/测试包在 Router 内）；`index.css` 引入 Tailwind。

- [ ] **Step 1: 建分支并初始化工程**

```bash
git switch dev && git switch -c feature/frontend-init
cd frontend 2>/dev/null || npm create vite@latest frontend -- --template react-ts
cd frontend && npm install
npm install react-router-dom react-markdown remark-gfm rehype-highlight highlight.js lucide-react
npm install -D tailwindcss @tailwindcss/vite vitest @testing-library/react @testing-library/user-event @testing-library/jest-dom jsdom
```
修改 `vite.config.ts`：`import { defineConfig } from "vitest/config"`，`plugins: [react(), tailwindcss()]`，`server: { proxy: { "/api": "http://localhost:8000" } }`，`test: { environment: "jsdom", setupFiles: "./src/test/setup.ts", globals: true }`。
`src/test/setup.ts`：`import "@testing-library/jest-dom";`。
`src/index.css`：`@import "tailwindcss";`。
`src/main.tsx`：引入 `index.css` 与 `highlight.js/styles/github.css`，渲染 `<BrowserRouter><App /></BrowserRouter>`。
`src/App.tsx`（占位，后续任务替换）：
```tsx
import { Route, Routes } from "react-router-dom";

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<div>DeepSeek Chat</div>} />
    </Routes>
  );
}
```
`package.json` scripts 确认：`"test": "vitest run"`。

- [ ] **Step 2: 写测试 `frontend/src/App.test.tsx`**

```tsx
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import App from "./App";

describe("App", () => {
  it("renders brand placeholder on home route", () => {
    render(<MemoryRouter initialEntries={["/"]}><App /></MemoryRouter>);
    expect(screen.getByText("DeepSeek Chat")).toBeInTheDocument();
  });
});
```

- [ ] **Step 3: 运行测试与构建**

Run: `cd frontend && npm test && npm run build`
Expected: `Test Files 1 passed`；`vite build` 成功。

- [ ] **Step 4: 提交并合回 dev**

```bash
git add frontend/
git commit -m "chore(frontend): scaffold Vite React TS app with Tailwind and Vitest"
# 按分支模板结束：合并回 dev 并删除 feature/frontend-init
```

---

### Task 9: 前端认证（API 客户端、AuthContext、登录/注册页、路由守卫）

**Files:**
- Create: `frontend/src/api/types.ts`
- Create: `frontend/src/api/client.ts`
- Create: `frontend/src/api/endpoints.ts`
- Create: `frontend/src/context/AuthContext.tsx`
- Create: `frontend/src/components/ProtectedRoute.tsx`
- Create: `frontend/src/pages/LoginPage.tsx`
- Create: `frontend/src/pages/RegisterPage.tsx`
- Modify: `frontend/src/App.tsx`、`frontend/src/main.tsx`
- Create: `frontend/src/test/utils.tsx`
- Create: `frontend/src/api/client.test.ts`、`frontend/src/pages/LoginPage.test.tsx`、`frontend/src/pages/RegisterPage.test.tsx`

**Interfaces:**
- Consumes: Task 8 的路由/测试环境；后端 `/api/auth/*` 契约。
- Produces:
  - `types.ts`：`User{id, username}`、`AuthResponse{access_token, token_type, user}`、`Conversation{id, title, model, created_at, updated_at}`、`Citation{url, title, start_index?, end_index?}`、`Message{id, role, content, reasoning_content, annotations, model, thinking, search, created_at}`、`ModelId = "deepseek-flash" | "deepseek-v4-pro"`、`ChatRequest{conversation_id, content, model, thinking, search}`、`SearchCall`、`SearchSource`、`SearchEvent`。
  - `client.ts`：`TOKEN_KEY = "deepseek_chat_token"`、`getToken()`、`setToken(token: string | null)`、`class ApiError extends Error { status: number }`、`apiFetch<T>(path: string, options?: { method?: string; body?: unknown; signal?: AbortSignal }): Promise<T>`。非 2xx 时解析 `detail` 抛 `ApiError`；401 且 `path` 不以 `/api/auth/` 开头 → `setToken(null)` 并 `window.dispatchEvent(new Event("auth:expired"))`。
  - `endpoints.ts`：`authApi.register(username, password)`、`authApi.login(username, password)`、`authApi.me()`。
  - `AuthContext.tsx`：`AuthProvider({children})`、`useAuth() -> {user, loading, login(username, password), register(username, password), logout()}`；挂载时有 token 调 `authApi.me()`，监听 `auth:expired` 清空 user。
  - `ProtectedRoute({children})`：`loading` 时显示"加载中…"，未登录 `<Navigate to="/login" replace />`。
  - `test/utils.tsx`：`renderWithAuth(ui, { route = "/" } = {})` 用 `MemoryRouter` + `AuthProvider` 包裹；每个测试前清理 `localStorage`。

- [ ] **Step 1: 建分支，写失败测试 `client.test.ts`、`LoginPage.test.tsx`、`RegisterPage.test.tsx`**

`client.test.ts`：
```ts
import { describe, expect, it, vi, beforeEach } from "vitest";
import { ApiError, apiFetch, getToken, setToken } from "./client";

beforeEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

describe("apiFetch", () => {
  it("throws ApiError with backend detail", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ detail: "用户名已存在" }), { status: 409 })));
    await expect(apiFetch("/api/auth/register", { method: "POST", body: {} })).rejects.toMatchObject({ status: 409, message: "用户名已存在" });
  });

  it("clears token and emits auth:expired on 401 for protected endpoints", async () => {
    setToken("abc");
    const listener = vi.fn();
    window.addEventListener("auth:expired", listener);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ detail: "未认证" }), { status: 401 })));
    await expect(apiFetch("/api/conversations")).rejects.toBeInstanceOf(ApiError);
    expect(getToken()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(1);
    window.removeEventListener("auth:expired", listener);
  });

  it("does not clear token on 401 from login", async () => {
    setToken("abc");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ detail: "用户名或密码错误" }), { status: 401 })));
    await expect(apiFetch("/api/auth/login", { method: "POST", body: {} })).rejects.toMatchObject({ status: 401 });
    expect(getToken()).toBe("abc");
  });
});
```
`LoginPage.test.tsx` 关键断言：
```tsx
it("submits credentials and navigates to chat on success", async () => {
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
    access_token: "tok", token_type: "bearer", user: { id: 1, username: "alice" },
  }), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  renderWithAuth(<LoginPage />, { route: "/login" });
  await userEvent.type(screen.getByLabelText("用户名"), "alice");
  await userEvent.type(screen.getByLabelText("密码"), "secret123");
  await userEvent.click(screen.getByRole("button", { name: "登录" }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
    "/api/auth/login", expect.objectContaining({ method: "POST" }),
  ));
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ username: "alice", password: "secret123" });
});

it("shows backend error message", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ detail: "用户名或密码错误" }), { status: 401 })));
  renderWithAuth(<LoginPage />, { route: "/login" });
  await userEvent.type(screen.getByLabelText("用户名"), "alice");
  await userEvent.type(screen.getByLabelText("密码"), "wrongpass");
  await userEvent.click(screen.getByRole("button", { name: "登录" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("用户名或密码错误");
});
```
`RegisterPage.test.tsx` 关键断言：
```tsx
it("shows mismatch error without calling fetch", async () => {
  const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
  renderWithAuth(<RegisterPage />, { route: "/register" });
  await userEvent.type(screen.getByLabelText("用户名"), "alice");
  await userEvent.type(screen.getByLabelText("密码"), "secret123");
  await userEvent.type(screen.getByLabelText("确认密码"), "different1");
  await userEvent.click(screen.getByRole("button", { name: "注册" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("两次输入的密码不一致");
  expect(fetchMock).not.toHaveBeenCalled();
});

it("registers and navigates to chat", async () => { /* fetch 201 → 断言 fetch 调用 /api/auth/register 且跳转到 "/" */ });
```

- [ ] **Step 2: 运行测试确认失败**

Run: `cd frontend && npm test`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现客户端、认证上下文与页面**

- `client.ts` 细节：有 body 时 `headers["Content-Type"] = "application/json"` 并 `JSON.stringify(body)`；有 token 且未显式传 `Authorization` 时加 `Authorization: Bearer <token>`；204 返回 `undefined as T`；响应 JSON 解析失败时 detail 用 `请求失败`。
- `endpoints.ts`：`authApi.register/login` → `apiFetch<AuthResponse>("/api/auth/register"|"/api/auth/login", { method: "POST", body: { username, password } })`；`me()` → `apiFetch<User>("/api/auth/me")`。
- `AuthContext.tsx`：登录/注册成功后 `setToken(res.access_token); setUser(res.user);`；`logout()`：`setToken(null); setUser(null);`；`auth:expired` 监听器 `setUser(null)`。
- `LoginPage`：标签「用户名」「密码」，按钮「登录」，错误用 `<p role="alert">`；成功后 `navigate("/")`；包含去注册页的 `<Link to="/register">`。已登录访问时 `<Navigate to="/" replace />`。
- `RegisterPage`：标签「用户名」「密码」「确认密码」，按钮「注册」；校验（用户名 `^[A-Za-z0-9_]{3,32}$`、密码 ≥6、两次一致）失败写 `role="alert"` 且不请求；成功 `navigate("/")`；含去登录页 `<Link to="/login">`。
- `App.tsx` 路由：`/login` → `LoginPage`；`/register` → `RegisterPage`；`/` → `<ProtectedRoute><div>聊天页面</div></ProtectedRoute>`（占位，Task 10 替换）。
- `main.tsx`：`<BrowserRouter><AuthProvider><App /></AuthProvider></BrowserRouter>`，并引入 `index.css`。

- [ ] **Step 4: 运行测试确认通过**

Run: `cd frontend && npm test`
Expected: 全部 passed

- [ ] **Step 5: 提交并合回 dev**

```bash
git add frontend/
git commit -m "feat(frontend): add auth client, context and login/register pages"
# 按分支模板结束：合并回 dev 并删除 feature/frontend-auth
```

---

### Task 10: 会话侧边栏与会话管理 UI

**Files:**
- Modify: `frontend/src/api/endpoints.ts`（追加 `conversationsApi`）
- Create: `frontend/src/components/ConversationItem.tsx`
- Create: `frontend/src/components/Sidebar.tsx`
- Create: `frontend/src/pages/ChatPage.tsx`
- Modify: `frontend/src/App.tsx`（`/` 路由改用 `ChatPage`）
- Create: `frontend/src/components/Sidebar.test.tsx`、`frontend/src/pages/ChatPage.test.tsx`

**Interfaces:**
- Consumes: Task 9 的 `apiFetch`、`AuthContext`、类型；后端 `/api/conversations` 契约。
- Produces:
  - `conversationsApi.list(): Promise<Conversation[]>`、`create(model?: ModelId): Promise<Conversation>`、`rename(id: number, title: string): Promise<Conversation>`、`remove(id: number): Promise<void>`、`messages(id: number): Promise<Message[]>`。
  - `Sidebar` props：`{ conversations: Conversation[]; activeId: number | null; onSelect(id: number): void; onCreate(): void; onRename(id: number, title: string): void; onDelete(id: number): void }`。
  - `ConversationItem` props：`{ conversation: Conversation; active: boolean; onSelect(): void; onRename(title: string): void; onDelete(): void }`。
  - `ChatPage`：受保护页面，含侧边栏与主区域；状态 `conversations`、`activeId`（加载后默认选中列表第一项）；主区域顶部显示当前会话标题（无选中时为「新对话」）、用户名与「退出」按钮。

- [ ] **Step 1: 建分支，写失败测试**

`Sidebar.test.tsx` 关键断言：
```tsx
const convs = [{ id: 1, title: "会话一", model: "deepseek-flash", created_at: "", updated_at: "" }];

it("selects, creates and deletes conversations", async () => {
  const props = { conversations: convs, activeId: 1, onSelect: vi.fn(), onCreate: vi.fn(), onRename: vi.fn(), onDelete: vi.fn() };
  render(<Sidebar {...props} />);
  await userEvent.click(screen.getByText("会话一"));
  expect(props.onSelect).toHaveBeenCalledWith(1);
  await userEvent.click(screen.getByRole("button", { name: "新建对话" }));
  expect(props.onCreate).toHaveBeenCalledTimes(1);
  await userEvent.click(screen.getByRole("button", { name: "删除会话" }));
  expect(props.onDelete).toHaveBeenCalledWith(1);
});

it("renames inline with Enter and cancels with Escape", async () => {
  const onRename = vi.fn();
  render(<Sidebar conversations={convs} activeId={1} onSelect={vi.fn()} onCreate={vi.fn()} onRename={onRename} onDelete={vi.fn()} />);
  await userEvent.click(screen.getByRole("button", { name: "重命名会话" }));
  const input = screen.getByLabelText("会话名称");
  await userEvent.clear(input);
  await userEvent.type(input, "改名字{Enter}");
  expect(onRename).toHaveBeenCalledWith(1, "改名字");
  await userEvent.click(screen.getByRole("button", { name: "重命名会话" }));
  await userEvent.type(screen.getByLabelText("会话名称"), "不要保存{Escape}");
  expect(onRename).toHaveBeenCalledTimes(1);
});
```
`ChatPage.test.tsx` 关键断言（mock `./api/endpoints` 的 `conversationsApi` 与 `authApi`/`useAuth` 所需 fetch）：
```tsx
it("loads conversations, creates, renames and deletes with confirm", async () => {
  conversationsApi.list.mockResolvedValue([conv(1, "会话一")]);
  conversationsApi.create.mockResolvedValue(conv(2, "新对话"));
  conversationsApi.rename.mockResolvedValue({ ...conv(1, "会话一"), title: "新名字" });
  conversationsApi.remove.mockResolvedValue(undefined);
  vi.spyOn(window, "confirm").mockReturnValue(true);
  renderWithAuth(<ChatPage />);
  expect(await screen.findByText("会话一")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "新建对话" }));
  expect(await screen.findByText("新对话")).toBeInTheDocument();
  expect(conversationsApi.create).toHaveBeenCalledWith("deepseek-flash");
  // 重命名：行内输入「新名字」+ Enter → conversationsApi.rename(1, "新名字") 且界面显示「新名字」
  // 删除：点击删除某会话 → window.confirm 被调用且为 true → conversationsApi.remove(id) 且该会话从列表移除
});

it("does not delete when confirm is cancelled", async () => { /* confirm 返回 false → remove 不被调用 */ });
```

- [ ] **Step 2: 运行测试确认失败**

Run: `cd frontend && npm test`
Expected: FAIL（组件不存在）

- [ ] **Step 3: 实现会话 API、侧边栏、会话条目与 ChatPage 骨架**

- `conversationsApi` 各方法与 REST 契约对应：`create(model = "deepseek-flash")` → `POST /api/conversations` body `{ model }`；`rename(id, title)` → `PATCH /api/conversations/${id}` body `{ title }`；`remove(id)` → `DELETE`；`list()`、`messages(id)` → `GET`。
- `ConversationItem`：显示标题与两个图标按钮（`aria-label="重命名会话"`、`aria-label="删除会话"`，用 lucide `Pencil`、`Trash2`）；编辑态渲染 `<input aria-label="会话名称">`，Enter/失焦提交非空且变化的值，Escape 取消并退出编辑；按钮点击 `stopPropagation`。
- `Sidebar`：样式按 Global Constraints 的视觉规范——浅灰背景侧边栏，顶部整宽白色圆角描边按钮「+ 新建对话」，会话项为圆角条（选中 `bg-gray-200`），空列表显示「还没有对话」，底部固定显示用户名与「退出」文字按钮；列表渲染 `ConversationItem`。
- `ChatPage`：`useAuth()` 取 `user`/`logout`，`useNavigate()`；挂载 `conversationsApi.list()`，设为列表并在非空时 `setActiveId(list[0].id)`；`handleCreate` → `conversationsApi.create("deepseek-flash")` → 插到列表头并选中；`handleRename` → `conversationsApi.rename` → 更新该项；`handleDelete` → `window.confirm("确定删除该会话吗？")` 为真才 `remove`，从列表移除，若删的是当前会话则选中剩余第一项或 `null`。主区域（纯白背景、对话列 `max-w-3xl mx-auto`）先显示标题占位「选择或新建对话开始聊天」；退出逻辑为 `logout(); navigate("/login")`（按钮位于 Sidebar 底部）。

- [ ] **Step 4: 运行测试确认通过**

Run: `cd frontend && npm test`
Expected: 全部 passed

- [ ] **Step 5: 提交并合回 dev**

```bash
git add frontend/
git commit -m "feat(frontend): add conversation sidebar with create, rename and delete"
# 按分支模板结束：合并回 dev 并删除 feature/frontend-conversations
```

---

### Task 11: 聊天流式发送与 Markdown 流式渲染

**Files:**
- Create: `frontend/src/types/ui.ts`
- Create: `frontend/src/api/stream.ts`
- Create: `frontend/src/components/MarkdownRenderer.tsx`
- Create: `frontend/src/components/MessageItem.tsx`
- Create: `frontend/src/components/MessageList.tsx`
- Create: `frontend/src/components/ChatInput.tsx`
- Modify: `frontend/src/pages/ChatPage.tsx`（消息加载、发送、流式状态、错误与停止）
- Modify: `frontend/src/index.css`（`.markdown-body` 排版样式）
- Create: `frontend/src/api/stream.test.ts`、`frontend/src/components/MarkdownRenderer.test.tsx`、`frontend/src/components/ChatInput.test.tsx`
- Modify: `frontend/src/pages/ChatPage.test.tsx`（追加流式相关用例）

**Interfaces:**
- Consumes: Task 9/10 的 API 客户端、`ChatPage`、类型。
- Produces:
  - `types/ui.ts`：`interface UiMessage { id: number; role: "user" | "assistant"; content: string; reasoning: string; annotations: Citation[]; searchEvents: SearchEvent[]; error: string | null; streaming: boolean; stopped?: boolean }`；`fromApiMessage(m: Message): UiMessage`。
  - `api/stream.ts`：`parseSseBuffer(buffer: string): { events: { event: string; data: any }[]; rest: string }`；`ChatStreamHandlers{ onMeta?, onReasoning?, onContent?, onSearch?, onAnnotations?, onDone?, onError? }`；`streamChat(body: ChatRequest, handlers: ChatStreamHandlers, signal?: AbortSignal): Promise<void>`（`POST /api/chat`，非 2xx 读 `detail` 抛 `ApiError`）。
  - `MarkdownRenderer({ content: string })`：react-markdown + `remarkGfm` + `rehypeHighlight`，不启用 raw HTML；`a` 组件强制 `target="_blank" rel="noopener noreferrer"`。
  - `ChatInput` props（最终形态，本任务先渲染输入框与发送/停止）：`{ onSend(content: string): void; onStop(): void; streaming: boolean; disabled?: boolean; model: ModelId; onModelChange(m: ModelId): void; thinking: boolean; onThinkingChange(v: boolean): void; search: boolean; onSearchChange(v: boolean): void }`。
  - `MessageItem({ message: UiMessage })`、`MessageList({ messages: UiMessage[] })`。
  - `ChatPage`：消息状态 `messages: UiMessage[]`、`streaming`、`model`（默认 `deepseek-flash`）、`thinking`（false）、`search`（false）；选中会话时加载历史消息。

- [ ] **Step 1: 建分支，写失败测试**

`stream.test.ts`：
```ts
import { parseSseBuffer } from "./stream";

it("parses split blocks and multiple events", () => {
  const first = parseSseBuffer('event: content\ndata: {"delta":"a"}\n\nevent: done\ndata: {"me');
  expect(first.events).toEqual([{ event: "content", data: { delta: "a" } }]);
  const second = parseSseBuffer(first.rest + 'ssage_id":1}');
  expect(second.rest).toBe("");
});
// 注：实际调用需保持跨块状态 —— 用 buffer 变量累积：const r = parseSseBuffer(buf); buf = r.rest;
```
（改写成累积 buffer 形式：先喂 `'event: content\ndata: {"delta":"a"}\n\nevent: done\ndata: {"me'`，断言得到 1 个事件且 `rest` 非空；再 `parseSseBuffer(rest + 'ssage_id":1}')` 得到 `event: "done"` 且 `rest === ""`。）
`streamChat` 用例：mock `global.fetch` 返回 `new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(...)); c.close(); } }), { status: 200 })`，断言 `onContent`、`onDone` 被调用；响应 400 `{"detail":"联网搜索仅支持 Flash 模型"}` 时抛 `ApiError` 且 `message` 一致。

`MarkdownRenderer.test.tsx`：
```tsx
it("renders markdown and escapes raw html", () => {
  const { container } = render(<MarkdownRenderer content={"# 标题\n\n- 项\n\n<script>alert(1)</script>\n\n[x](https://a.com)"} />);
  expect(screen.getByRole("heading", { name: "标题" })).toBeInTheDocument();
  expect(container.querySelector("script")).toBeNull();
  expect(screen.getByText(/alert\(1\)/)).toBeInTheDocument();
  const link = screen.getByRole("link", { name: "x" });
  expect(link).toHaveAttribute("target", "_blank");
  expect(link).toHaveAttribute("rel", "noopener noreferrer");
});
```
`ChatInput.test.tsx`：
```tsx
function setup(overrides = {}) {
  const props = { onSend: vi.fn(), onStop: vi.fn(), streaming: false, model: "deepseek-flash" as const,
    onModelChange: vi.fn(), thinking: false, onThinkingChange: vi.fn(), search: false, onSearchChange: vi.fn(), ...overrides };
  render(<ChatInput {...props} />);
  return props;
}
it("sends trimmed text on Enter but not on Shift+Enter or blank", async () => {
  const props = setup();
  const box = screen.getByPlaceholderText("给 DeepSeek 发送消息");
  await userEvent.type(box, "   ");
  await userEvent.keyboard("{Enter}");
  expect(props.onSend).not.toHaveBeenCalled();
  await userEvent.type(box, "你好{Shift>}{Enter}{/Shift}");
  expect(props.onSend).not.toHaveBeenCalled();
  await userEvent.type(box, "{Enter}");
  expect(props.onSend).toHaveBeenCalledWith("你好");
  expect((box as HTMLTextAreaElement).value).toBe("");
});
it("shows stop button while streaming and disables input", async () => {
  const props = setup({ streaming: true });
  expect(screen.getByPlaceholderText("给 DeepSeek 发送消息")).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "停止" }));
  expect(props.onStop).toHaveBeenCalledTimes(1);
});
```
`ChatPage.test.tsx` 追加（mock `@/api/stream` 或 `./api/stream` 的 `streamChat`）：
- `loads history messages when a conversation is selected`：mock `conversationsApi.messages` 返回两条历史 → 界面显示用户文本与渲染后的助手 Markdown（`**回答**` 渲染为 `<strong>回答</strong>`）。
- `streams assistant content and disables input until done`：mock `streamChat` 依次调用 `handlers.onMeta({conversation_id:1,user_message_id:1,title:"你好"})`、`onContent({delta:"## 标题"})`、`onReasoning({delta:"思考中"})`、`onDone({message_id:2,finish_reason:"stop",usage:{}})`；断言发送后用户气泡与"标题"标题出现、`onSend` 期间输入框 disabled、done 后恢复可用、请求 body 为 `{conversation_id, content, model:"deepseek-flash", thinking:false, search:false}`。
- `shows error bar and keeps already streamed content`：`onContent({delta:"部分"})` 后 `onError({message:"DeepSeek API Key 无效"})` → 断言 `role="alert"` 文本且"部分"仍在，输入恢复。
- `stop aborts the stream and marks message stopped`：mock `streamChat` 挂起直到 signal abort（返回 promise，监听 `signal.addEventListener("abort", ...)`）；点击"停止" → signal.aborted 为 true，显示"已停止"，输入恢复。

- [ ] **Step 2: 运行测试确认失败**

Run: `cd frontend && npm test`
Expected: FAIL（新模块不存在）

- [ ] **Step 3: 实现流式客户端、渲染组件与 ChatPage 集成**

- `stream.ts`：`parseSseBuffer` 按 `\n\n` 切分完整块，剩余部分作为 `rest` 返回；块内逐行匹配 `event:` 与 `data:`，无 `data` 的块跳过，`JSON.parse` 失败跳过；`streamChat` 循环 `reader.read()`，`TextDecoder({ stream: true })` 解码后累积 buffer 并逐个分发每个已知事件给对应 handler（未知事件忽略）；请求头带 `Content-Type: application/json` 与 `Authorization`；`signal` 透传给 fetch；非 2xx 解析 `detail` 抛 `ApiError`。
- `MarkdownRenderer`：外层 `<div className="markdown-body">`，`react-markdown` 配置 `remarkPlugins={[remarkGfm]}`、`rehypePlugins={[rehypeHighlight]}`，自定义 `a` 组件；不引入 `rehype-raw`。
- `index.css`：`.markdown-body` 补齐标题、段落、列表、代码块（`pre` 圆角背景、横向滚动）、行内代码、表格、引用、链接样式。
- `ChatInput`：白色圆角卡片容器（`rounded-2xl border border-gray-200 shadow-sm bg-white`），受控无边框 `textarea`（`placeholder="给 DeepSeek 发送消息"`，`resize-none`），`onKeyDown` 中 Enter 且未按 Shift 且有 trim 内容且非 streaming → `onSend(trimmed)` 并清空；底部工具行右侧渲染圆形蓝色按钮（`aria-label="发送"`、`↑` 图标；streaming 时变 `aria-label="停止"`、方形图标并调用 `onStop`），输入为空或 streaming 时禁用（streaming 时停止按钮可用）；底部工具行左侧后续任务放 pill 开关；首轮本任务只渲染 textarea 与发送/停止。
- `MessageList`：映射 `MessageItem`；末尾哨兵 `div` 在消息变化时 `scrollIntoView?.({ block: "end" })`（可选链防御 jsdom）；容器居中 `max-w-3xl mx-auto`。
- `MessageItem`：用户消息右对齐浅蓝圆角气泡（`bg-blue-50 rounded-2xl px-4 py-2`，纯文本）；助手消息整宽纯文本无气泡，`MarkdownRenderer` 渲染 `message.content`；`message.error` 存在时渲染 `<p role="alert">`（浅红底红字）；`message.stopped` 显示"已停止"。
- `ChatPage`：
  - `selectConversation(id)`：若有进行中请求先 abort；`setActiveId(id)`；`conversationsApi.messages(id)` → `setMessages(list.map(fromApiMessage))`。
  - `handleSend(content)`：若 `streaming` 直接返回；若无 `activeId` 先 `conversationsApi.create(model)` 并插入列表头；乐观追加用户消息与助手占位（`streaming: true`，`id` 用递减负数）；构造 `AbortController` 存入 ref；`streamChat(body, handlers, controller.signal)`：
    - `onMeta`：用返回标题更新列表与当前会话标题；
    - `onReasoning`：更新占位消息 `reasoning += delta`；
    - `onContent`：更新占位消息 `content += delta`；
    - `onDone`：置 `streaming: false`、`id = message_id`；把当前会话移到列表顶部；
    - `onError`：置 `error`、`streaming: false`；
    - 增量用 `requestAnimationFrame` 合并（无 rAF 时退回 `setTimeout(0)`），最终 `waitFor` 可观察到完整文本；
    - `catch`：若 `name === "AbortError"` 不做错误处理（停止逻辑已标记）；否则显示 `服务异常，请稍后重试`。
  - `handleStop()`：`controller.abort()`；把当前 streaming 的助手消息置 `streaming: false, stopped: true`。
  - 渲染 `Sidebar` + 主区域：`MessageList` + `ChatInput`；`streaming` 时 `ChatInput` 的 `streaming` 为 true；`ChatInput` 的回调接线到 `handleSend`/`handleStop`，model/thinking/search 状态先放 ChatPage。

- [ ] **Step 4: 运行测试与构建确认通过**

Run: `cd frontend && npm test && npm run build`
Expected: 全部 passed；构建成功

- [ ] **Step 5: 提交并合回 dev**

```bash
git add frontend/
git commit -m "feat(frontend): add streaming chat with markdown rendering"
# 按分支模板结束：合并回 dev 并删除 feature/frontend-chat-stream
```

---

### Task 12: 深度思考 UI

**Files:**
- Create: `frontend/src/components/ThinkingBlock.tsx`
- Modify: `frontend/src/components/MessageItem.tsx`（有思考内容时在正文上方渲染 `ThinkingBlock`）
- Modify: `frontend/src/components/ChatInput.tsx`（追加「深度思考」开关）
- Modify: `frontend/src/pages/ChatPage.tsx`（接线 `thinking` 状态到 `ChatInput` 与 `streamChat` body）
- Create: `frontend/src/components/ThinkingBlock.test.tsx`
- Modify: `frontend/src/components/ChatInput.test.tsx`、`frontend/src/pages/ChatPage.test.tsx`

**Interfaces:**
- Consumes: Task 11 的 `UiMessage`、`MarkdownRenderer`、`ChatInput`、`ChatPage`。
- Produces: `ThinkingBlock({ content: string; streaming: boolean })`；`ChatInput` 渲染 pill 开关按钮「深度思考」（`<button type="button" aria-pressed={thinking}>`）；`ChatPage` 把 `thinking` 传入 `streamChat` 请求体。

- [ ] **Step 1: 建分支，写失败测试**

`ThinkingBlock.test.tsx`：
```tsx
it("expands while streaming and collapses when finished", async () => {
  const { rerender } = render(<ThinkingBlock content="推理过程" streaming={true} />);
  expect(screen.getByRole("button", { name: /深度思考中/ })).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByText("推理过程")).toBeVisible();
  rerender(<ThinkingBlock content="推理过程" streaming={false} />);
  expect(screen.getByRole("button", { name: /已深度思考/ })).toHaveAttribute("aria-expanded", "false");
  await userEvent.click(screen.getByRole("button", { name: /已深度思考/ }));
  expect(screen.getByRole("button", { name: /已深度思考/ })).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByText("推理过程")).toBeVisible();
});
```
`ChatInput.test.tsx` 追加：`screen.getByRole("button", { name: "深度思考" })` 初始 `aria-pressed="false"`；点击后 `onThinkingChange(true)` 被调用；`thinking={true}` 时该按钮 `aria-pressed="true"`。
`ChatPage.test.tsx` 追加：点击「深度思考」开关后发送 → `streamChat` 收到的 body 中 `thinking: true`；流式 `onReasoning` 增量渲染在思考面板内，完成后标题为"已深度思考"且默认收起。

- [ ] **Step 2: 运行测试确认失败**

Run: `cd frontend && npm test`
Expected: FAIL（ThinkingBlock 不存在）

- [ ] **Step 3: 实现思考面板与开关接线**

- `ThinkingBlock`：内部 `open` 状态；`useEffect` 中 `streaming` 为真时 `setOpen(true)`，变为假时 `setOpen(false)`；按钮标题 `streaming ? "深度思考中…" : "已深度思考"`（带 Chevron 图标与 `aria-expanded={open}`）；展开时渲染 `<MarkdownRenderer content={content} />`，样式弱化（边框/浅灰底）。
- `MessageItem`：助手消息在 `message.reasoning` 非空时于正文上方渲染 `<ThinkingBlock content={message.reasoning} streaming={message.streaming} />`。思考增量期间正文可能为空，依然显示。
- `ChatInput`：在操作栏（底部工具行）左侧加 pill 按钮 `<button type="button" aria-pressed={thinking} onClick={() => onThinkingChange(!thinking)} disabled={streaming}>深度思考</button>`（`rounded-full border px-3 py-1 text-sm`，未选中白底灰边，`aria-pressed` 为真时蓝字浅蓝底蓝边）。
- `ChatPage`：已有 `thinking` 状态，传给 `ChatInput` 的 `thinking`/`onThinkingChange`，并确保 `streamChat` body 使用 `thinking` 状态。
- 确认 `UiMessage.reasoning` 与 `onReasoning` 累加逻辑已在 Task 11 存在。

- [ ] **Step 4: 运行测试确认通过**

Run: `cd frontend && npm test`
Expected: 全部 passed

- [ ] **Step 5: 提交并合回 dev**

```bash
git add frontend/
git commit -m "feat(frontend): add deep thinking toggle and collapsible reasoning panel"
# 按分支模板结束：合并回 dev 并删除 feature/frontend-thinking
```

---

### Task 13: 模型切换 UI（Flash / V4 Pro）

**Files:**
- Modify: `frontend/src/components/ChatInput.tsx`（模型下拉）
- Modify: `frontend/src/pages/ChatPage.tsx`（`model` 状态、按会话恢复、创建与发送时使用）
- Modify: `frontend/src/components/ChatInput.test.tsx`、`frontend/src/pages/ChatPage.test.tsx`

**Interfaces:**
- Consumes: Task 11 的 `ChatInput` 完整 props（`model`、`onModelChange` 已声明）、`ChatPage` 的 `model` 状态、`conversationsApi.create(model)`。
- Produces: `ChatInput` 渲染 `<select aria-label="模型">`（选项文案 `DeepSeek-V4.1-Flash` = `deepseek-flash`、`DeepSeek-V4-Pro` = `deepseek-v4-pro`）；`ChatPage` 在选中会话时 `setModel(conv.model as ModelId)`，发送成功（`onMeta`/`onDone`）后把本地会话的 `model` 更新为本次使用的值。

- [ ] **Step 1: 建分支，写失败测试**

`ChatInput.test.tsx` 追加：
```tsx
it("switches model through the select", async () => {
  const props = setup();
  const select = screen.getByLabelText("模型") as HTMLSelectElement;
  expect(select.value).toBe("deepseek-flash");
  await userEvent.selectOptions(select, "deepseek-v4-pro");
  expect(props.onModelChange).toHaveBeenCalledWith("deepseek-v4-pro");
  expect(screen.getByRole("option", { name: "DeepSeek-V4.1-Flash" })).toHaveValue("deepseek-flash");
  expect(screen.getByRole("option", { name: "DeepSeek-V4-Pro" })).toHaveValue("deepseek-v4-pro");
});
```
`ChatPage.test.tsx` 追加：
- `restores conversation model on selection`：两条会话分别 `deepseek-flash` / `deepseek-v4-pro`，点击第二条 → 下拉值为 `deepseek-v4-pro`。
- `sends selected model`：选择 `DeepSeek-V4-Pro` 后发送 → `streamChat` 调用 body 中 `model === "deepseek-v4-pro"`；`conversationsApi.create` 新建会话时传当前 model。

- [ ] **Step 2: 运行测试确认失败**

Run: `cd frontend && npm test`
Expected: FAIL（找不到「模型」下拉）

- [ ] **Step 3: 实现模型下拉与状态接线**

- `ChatInput`：在底部工具行右侧加 `<select aria-label="模型" value={model} onChange={(e) => onModelChange(e.target.value as ModelId)} disabled={streaming}>`（`rounded-full border px-3 py-1 text-sm text-gray-600`），选项 `<option value="deepseek-flash">DeepSeek-V4.1-Flash</option>`、`<option value="deepseek-v4-pro">DeepSeek-V4-Pro</option>`，位于圆形发送按钮左侧。
- `ChatPage`：`selectConversation` 时 `setModel((conv.model as ModelId) ?? "deepseek-flash")`；`handleCreate` 传当前 `model` 并保持其选中；`handleSend` body 中 `model` 取当前状态；`onDone` 把 `conversations` 中当前会话的 `model` 更新为本次发送使用值并置顶。

- [ ] **Step 4: 运行测试确认通过**

Run: `cd frontend && npm test`
Expected: 全部 passed

- [ ] **Step 5: 提交并合回 dev**

```bash
git add frontend/
git commit -m "feat(frontend): add Flash and V4 Pro model switch"
# 按分支模板结束：合并回 dev 并删除 feature/frontend-model-switch
```

---

### Task 14: 联网搜索 UI（搜索过程、参考来源、开关与模型锁定）

**Files:**
- Create: `frontend/src/lib/search.ts`
- Create: `frontend/src/components/SearchSteps.tsx`
- Modify: `frontend/src/components/MessageItem.tsx`（渲染搜索步骤与参考来源）
- Modify: `frontend/src/components/ChatInput.tsx`（「联网搜索」开关与锁定规则）
- Modify: `frontend/src/pages/ChatPage.tsx`（接线 `search` 状态、累积 `searchEvents` 与 `annotations`）
- Create: `frontend/src/lib/search.test.ts`、`frontend/src/components/SearchSteps.test.tsx`
- Modify: `frontend/src/components/ChatInput.test.tsx`、`frontend/src/pages/ChatPage.test.tsx`

**Interfaces:**
- Consumes: Task 11 的 `UiMessage`/`MessageItem`/`ChatInput`/`ChatPage`、Task 13 的模型选择状态、`SearchEvent` 类型。
- Produces:
  - `frontend/src/lib/search.ts`：`collectSearchInfo(events: SearchEvent[]): { active: boolean; queries: string[]; sources: { url: string; title: string }[]; failed: boolean }`（按 `call` 的 `id` 配对 started/completed；`queries` 取 `call.action.queries`，`action.type === "open_page"` 时取 `[action.url]`；来源按 `url` 去重；`active` 为存在未 completed 的调用；`failed` 为存在 `status === "failed"` 的调用）。
  - `SearchSteps({ events: SearchEvent[] })`。
  - `ChatInput` 渲染 pill 开关按钮「联网搜索」（`<button type="button" aria-pressed={search}>`）；点击开启时若 `model !== "deepseek-flash"` 先 `onModelChange("deepseek-flash")` 再 `onSearchChange(true)`；`search === true` 时模型 `<select>` 禁用并显示提示「联网搜索仅支持 Flash 模型」。
  - `ChatPage` 在 `onSearch` 时把事件 append 到当前助手消息的 `searchEvents`；`onAnnotations` 时把 `items` 写入 `annotations`。

- [ ] **Step 1: 建分支，写失败测试**

`search.test.ts`：
```ts
import { collectSearchInfo } from "./search";

it("collects queries, sources and failure state from search events", () => {
  const events = [
    { type: "call_started" as const, step: 0, call: { id: "c1", action: { type: "search", queries: ["天气"] } } },
    { type: "call_completed" as const, step: 0, call: { id: "c1", status: "completed",
      sources: [{ type: "url", url: "https://a.com", title: "A" }, { type: "url", url: "https://a.com", title: "A" }] } },
  ];
  expect(collectSearchInfo(events)).toEqual({
    active: false, queries: ["天气"], sources: [{ url: "https://a.com", title: "A" }], failed: false,
  });
  expect(collectSearchInfo([events[0]]).active).toBe(true);
  expect(collectSearchInfo([{ type: "call_completed", step: 0, call: { id: "c2", status: "failed" } }]).failed).toBe(true);
});
```
`SearchSteps.test.tsx`：进行中显示「正在搜索：天气」；完成后显示「已搜索 1 个来源」并渲染链接；失败显示「搜索失败，已基于模型知识回答」。
`ChatInput.test.tsx` 追加：
```tsx
it("locks model to Flash while web search is enabled", async () => {
  const props = setup({ model: "deepseek-v4-pro" });
  await userEvent.click(screen.getByRole("button", { name: "联网搜索" }));
  expect(props.onModelChange).toHaveBeenCalledWith("deepseek-flash");
  expect(props.onSearchChange).toHaveBeenCalledWith(true);
});
it("disables model select when search is true", () => {
  setup({ search: true });
  expect(screen.getByLabelText("模型")).toBeDisabled();
  expect(screen.getByText("联网搜索仅支持 Flash 模型")).toBeInTheDocument();
});
```
`ChatPage.test.tsx` 追加：
- `sends search flag and shows search steps and citations`：点击「联网搜索」开关 → 发送 → `streamChat` body 中 `search === true` 且 `model === "deepseek-flash"`；mock 流回调 `onSearch(call_started/query "天气")`、`onSearch(call_completed/sources)`、`onAnnotations({items:[{url:"https://a.com", title:"A"}]})`、`onContent({delta:"答案"})`、`onDone` → 断言界面出现"已搜索 1 个来源"、参考来源链接 `A`（`target="_blank"`）。

- [ ] **Step 2: 运行测试确认失败**

Run: `cd frontend && npm test`
Expected: FAIL（`lib/search` 不存在等）

- [ ] **Step 3: 实现搜索信息聚合、步骤组件与接线**

- `collectSearchInfo` 按 Interface 定义实现（`call.id` 缺省时用 `step` 兜底配对）。
- `SearchSteps`：`events.length === 0` 返回 `null`；有事件时渲染一行状态文本（进行中「正在搜索：{queries.join("、")}」；失败「搜索失败，已基于模型知识回答」；完成「已搜索 {sources.length} 个来源」）；`sources.length > 0` 时列出可点击来源（`target="_blank" rel="noopener noreferrer"`）。
- `MessageItem`：助手消息在 `message.searchEvents.length > 0` 时于思考面板下方、正文上方渲染 `<SearchSteps events={message.searchEvents} />`；正文之后若 `message.annotations.length > 0` 渲染「参考来源」节：按 `url` 去重，列出标题链接（无标题用 url），新窗口打开。
- `ChatInput`：底部工具行左侧（深度思考 pill 之后）加 `<button type="button" aria-pressed={search} onClick={handleSearchToggle} disabled={streaming}>联网搜索</button>`（pill 样式同深度思考）；`handleSearchToggle()`：`const next = !search; if (next && model !== "deepseek-flash") onModelChange("deepseek-flash"); onSearchChange(next);`；`search` 为真时模型 `<select>` `disabled`，并在输入卡片下方或工具行内渲染 `<span>联网搜索仅支持 Flash 模型</span>`。
- `ChatPage`：`onSearch` 回调把 `data` append 到当前占位消息的 `searchEvents`；`onAnnotations` 回调设置 `annotations: data.items`；`handleSend` body 传 `search` 状态。

- [ ] **Step 4: 运行测试确认通过**

Run: `cd frontend && npm test`
Expected: 全部 passed

- [ ] **Step 5: 提交并合回 dev**

```bash
git add frontend/
git commit -m "feat(frontend): add web search toggle, search steps and citations"
# 按分支模板结束：合并回 dev 并删除 feature/frontend-search
```

---

### Task 15: 前端 Dockerfile 与 nginx 配置

**Files:**
- Create: `frontend/Dockerfile`
- Create: `frontend/nginx.conf`
- Create: `frontend/.dockerignore`

**Interfaces:**
- Consumes: Task 8–14 的完整前端工程（含 `package-lock.json` 与 `npm run build`）。
- Produces: 前端镜像（nginx 托管 `dist`，`/api/` 反代 `backend:8000` 且关闭缓冲）。

- [ ] **Step 1: 建分支，写三个文件**

`frontend/Dockerfile`：
```dockerfile
FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:alpine
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
```
`frontend/nginx.conf`：
```nginx
server {
    listen 80;
    server_name _;
    root /usr/share/nginx/html;
    index index.html;

    location / {
        try_files $uri $uri/ /index.html;
    }

    location /api/ {
        proxy_pass http://backend:8000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header Connection "";
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 600s;
    }
}
```
`frontend/.dockerignore`：`node_modules`、`dist`、`.env`、`*.log`。

- [ ] **Step 2: 构建验证**

Run: `cd frontend && docker build -t deepseek-chat-frontend:test .`
Expected: 镜像构建成功（退出码 0）

- [ ] **Step 3: 提交并合回 dev**

```bash
git add frontend/Dockerfile frontend/nginx.conf frontend/.dockerignore
git commit -m "build(frontend): add multi-stage Dockerfile and nginx config"
# 按分支模板结束：合并回 dev 并删除 feature/frontend-docker
```

---

### Task 16: 后端 Dockerfile

**Files:**
- Create: `backend/Dockerfile`
- Create: `backend/.dockerignore`

**Interfaces:**
- Consumes: Task 3–7 的后端工程与 `requirements.txt`。
- Produces: 后端镜像（`uvicorn app.main:app --host 0.0.0.0 --port 8000`）。

- [ ] **Step 1: 建分支，写两个文件**

`backend/Dockerfile`：
```dockerfile
FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
```
`backend/.dockerignore`：`.venv`、`__pycache__`、`*.pyc`、`.pytest_cache`、`tests`、`.env`、`*.db`。

- [ ] **Step 2: 构建验证**

Run: `cd backend && docker build -t deepseek-chat-backend:test .`
Expected: 镜像构建成功（退出码 0）

- [ ] **Step 3: 提交并合回 dev**

```bash
git add backend/Dockerfile backend/.dockerignore
git commit -m "build(backend): add Dockerfile for FastAPI service"
# 按分支模板结束：合并回 dev 并删除 feature/backend-docker
```

---

### Task 17: Docker Compose 三容器编排与 README

**Files:**
- Create: `docker-compose.yml`
- Create: `.env.example`
- Modify: `README.md`（补充完整的运行与部署说明）

**Interfaces:**
- Consumes: Task 15 的 `frontend/Dockerfile`、Task 16 的 `backend/Dockerfile`；环境变量名见 Global Constraints。
- Produces: `docker compose up -d --build` 一键启动 `db`（healthy）→ `backend` → `frontend`。

- [ ] **Step 1: 建分支，写 `docker-compose.yml`、`.env.example` 与 README**

`docker-compose.yml`：
```yaml
services:
  db:
    image: mysql:8.4
    environment:
      MYSQL_DATABASE: ${MYSQL_DATABASE}
      MYSQL_USER: ${MYSQL_USER}
      MYSQL_PASSWORD: ${MYSQL_PASSWORD}
      MYSQL_ROOT_PASSWORD: ${MYSQL_ROOT_PASSWORD}
    command: ["--character-set-server=utf8mb4", "--collation-server=utf8mb4_unicode_ci"]
    volumes:
      - mysql_data:/var/lib/mysql
    healthcheck:
      test: ["CMD", "mysqladmin", "ping", "-h", "127.0.0.1", "-u", "root", "-p${MYSQL_ROOT_PASSWORD}"]
      interval: 5s
      timeout: 5s
      retries: 20

  backend:
    build: ./backend
    environment:
      DEEPSEEK_API_KEY: ${DEEPSEEK_API_KEY}
      DEEPSEEK_BASE_URL: ${DEEPSEEK_BASE_URL:-https://api.deepseek.com}
      JWT_SECRET: ${JWT_SECRET}
      DATABASE_URL: mysql+pymysql://${MYSQL_USER}:${MYSQL_PASSWORD}@db:3306/${MYSQL_DATABASE}?charset=utf8mb4
    ports:
      - "8000:8000"
    depends_on:
      db:
        condition: service_healthy

  frontend:
    build: ./frontend
    ports:
      - "8080:80"
    depends_on:
      - backend

volumes:
  mysql_data:
```
`.env.example`：
```dotenv
DEEPSEEK_API_KEY=sk-your-key-here
DEEPSEEK_BASE_URL=https://api.deepseek.com
JWT_SECRET=change-me-to-a-long-random-string
MYSQL_DATABASE=deepseek_chat
MYSQL_USER=deepseek
MYSQL_PASSWORD=deepseek
MYSQL_ROOT_PASSWORD=rootpass
```
`README.md` 补充：项目简介、功能列表、技术栈、目录结构、本地开发步骤（后端 venv + pytest；前端 `npm install && npm run dev`，依赖 `vite` 代理到 8000）、Docker 部署步骤（`cp .env.example .env` 并填写 `DEEPSEEK_API_KEY` → `docker compose up -d --build` → 访问 `http://localhost:8080`）、环境变量表、gitflow 说明。

- [ ] **Step 2: 验证 compose 配置与启动**

```bash
docker compose config -q                     # 期望退出码 0
cp .env.example .env                         # 用户填入真实 DEEPSEEK_API_KEY 后执行下一步
docker compose up -d --build
docker compose ps                            # 期望 db 为 healthy，backend/frontend 为 running
curl -s http://localhost:8000/api/health     # 期望 {"status":"ok"}
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:8080/   # 期望 200
```
Expected: 以上全部符合预期；若 db 未 healthy，`docker compose logs db` 排查后重试。

- [ ] **Step 3: 提交并合回 dev**

```bash
git add docker-compose.yml .env.example README.md
git commit -m "build: add docker compose for frontend, backend and mysql"
# 按分支模板结束：合并回 dev 并删除 feature/docker-compose
```

---

### Task 18: dev 集成验收、推送与 PR 合并

**Files:**
- 无新增代码；必要时修复验收中发现的问题（在从 dev 新切的 `feature/fix-*` 分支上修复并合回 dev）。

**Interfaces:**
- Consumes: Task 1–17 全部合并在 `dev`；用户已提供 `DEEPSEEK_API_KEY`；GitHub 仓库可 push。
- Produces: 远程 `dev` 与 `main` 最新；`main` 通过 PR 合并；验收证据留存。

- [ ] **Step 1: 完整回归**

```bash
git switch dev && git status
cd backend && python -m pytest -q && cd ..
cd frontend && npm test && npm run build && cd ..
docker compose up -d --build
```
Expected: 后端/前端测试全部通过；构建成功；compose 三容器运行正常、db healthy。

- [ ] **Step 2: 按设计文档 §13 手工验收矩阵逐项验证（需真实 Key）**

逐项勾选：注册/登录/退出、新建/重命名/删除/切换会话、流式 Markdown 渲染（刷新后历史仍在）、深度思考面板、联网搜索步骤与来源、Flash ↔ V4 Pro 切换与搜索锁定、重启容器后数据仍在（卷持久化）。发现问题按分支模板切 `feature/fix-<slug>` 修复并合回 dev 后重跑 Step 1。

- [ ] **Step 3: 推送 dev**

```bash
git push -u origin dev
```

- [ ] **Step 4: 创建 PR 并合并到 main**

在 GitHub 网页（或已安装 `gh` 时用 `gh pr create --base main --head dev`）创建 `dev → main` 的 PR，描述中列出功能与验收结果；等待检查后选择 Merge commit 合并。

- [ ] **Step 5: 合并后核对与留证**

```bash
git fetch origin
git log --graph --oneline --decorate --all | head -40   # main 仅含合并提交；feature 分支均已合入 dev
```
确认：远程 `main` 分支保护规则开启（截图留证：Require PR before merging、禁止 force push、禁止 deletions、Do not allow bypassing）；PR 链接已保存；`git status` 干净（`.env` 未被跟踪）。

---

## 自检记录（写作时已执行）

- **Spec 覆盖**：评分表 16 项均有对应任务——前后端初始化（Task 3/8）、规格与计划文档（Task 2）、gitflow 与 hooks（Task 1 + 各任务分支模板）、PR 与 main 保护（Task 1 前置 + Task 18）、Dockerfile（Task 15/16）、compose 三容器（Task 17）、登录注册（Task 4/9）、Markdown 流式渲染（Task 11）、深度思考（Task 6/7/12）、联网搜索（Task 6/7/14）、会话管理（Task 5/10）、模型切换（Task 13）。
- **Review Focus 测试归属**：1 → Task 5（`test_user_cannot_access_other_users_conversation`）、Task 7（`test_chat_rejects...foreign_conversation`）；2 → Task 6（非 200 / error chunk）、Task 7（`test_chat_upstream_error_saves_no_empty_assistant`、`partial_then_error`）、Task 11（`shows error bar...`）；3 → Task 7（`test_chat_client_disconnect_saves_partial_cancelled`）、Task 11（`stop aborts the stream...`）；4 → Task 11（`MarkdownRenderer.test.tsx` raw html 用例）；5 → Task 7（`test_chat_search_with_v4_pro_returns_400`）、Task 13（模型锁定相关用例）、Task 14（`SearchSteps` 失败文案、`ChatInput` 锁定用例）。
