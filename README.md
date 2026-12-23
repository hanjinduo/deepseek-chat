# DeepSeek 聊天页面

一套使用 React + FastAPI + MySQL 开发的 DeepSeek 聊天页面，接入 DeepSeek 官方 API（`deepseek-flash` / `deepseek-v4-pro`）。

## 功能

- 用户注册、登录（JWT）
- SSE 流式对话输出，Markdown 实时渲染（GFM 表格/列表/代码块高亮）
- 深度思考：展示思考过程折叠面板
- 联网搜索：展示搜索步骤与参考来源（仅 `deepseek-flash` 模型支持）
- 会话管理：会话列表、新建对话、重命名、删除、历史消息加载
- 模型切换：`DeepSeek-V4.1-Flash` 与 `DeepSeek-V4-Pro`
- Docker Compose 一键编排前端、后端、MySQL 三个容器

## 技术栈

| 层 | 技术 |
|---|---|
| 前端 | React 19 + TypeScript + Vite + Tailwind CSS v4 + react-markdown + react-router-dom |
| 后端 | FastAPI + SQLAlchemy 2 + PyMySQL + PyJWT + bcrypt + httpx |
| 数据库 | MySQL 8.4（utf8mb4） |
| 部署 | Docker 多阶段构建 + nginx + Docker Compose |

## 目录结构

```
.
├── backend/                    # FastAPI 后端
│   ├── app/
│   │   ├── main.py             # 应用装配、CORS、建表、健康检查
│   │   ├── config.py           # 环境变量配置
│   │   ├── database.py         # SQLAlchemy engine / session
│   │   ├── models.py           # User / Conversation / Message
│   │   ├── schemas.py          # Pydantic 请求/响应模型
│   │   ├── security.py         # bcrypt 密码哈希、JWT
│   │   ├── deps.py             # 当前用户依赖
│   │   ├── routers/            # auth / conversations / chat
│   │   └── services/           # DeepSeek 流式客户端、SSE 格式化
│   ├── tests/                  # pytest 测试
│   ├── requirements.txt
│   └── Dockerfile
├── frontend/                   # React 前端
│   ├── src/
│   │   ├── api/                # fetch 封装、SSE 解析、接口
│   │   ├── components/         # 侧边栏、消息列表、Markdown、输入区等
│   │   ├── context/            # AuthContext
│   │   ├── pages/              # LoginPage / RegisterPage / ChatPage
│   │   ├── lib/                # 搜索信息聚合
│   │   └── types/              # UI 消息类型
│   ├── nginx.conf
│   └── Dockerfile
├── docs/superpowers/           # 规格设计文档与实现计划
├── scripts/hooks/              # gitflow 本地保护 hooks
├── docker-compose.yml
├── .env.example
└── README.md
```

## Docker 部署（推荐）

前置条件：已安装 Docker Desktop / Docker Engine，并拥有可用的 `DEEPSEEK_API_KEY`。

```bash
cp .env.example .env
# 编辑 .env，至少填写 DEEPSEEK_API_KEY，建议替换 JWT_SECRET 与数据库密码
docker compose up -d --build
```

启动后访问：

- 前端页面：<http://localhost:8080>
- 后端健康检查：<http://localhost:8000/api/health>

常用命令：

```bash
docker compose ps            # 查看容器状态（db 应为 healthy）
docker compose logs -f backend
docker compose down          # 停止并移除容器（保留数据卷）
docker compose down -v       # 同时删除 MySQL 数据卷
```

### 环境变量（根目录 `.env`）

| 变量 | 说明 | 示例 |
|---|---|---|
| `DEEPSEEK_API_KEY` | DeepSeek 官方 API Key（必填，仅在服务端使用） | `sk-...` |
| `DEEPSEEK_BASE_URL` | DeepSeek API 地址 | `https://api.deepseek.com` |
| `JWT_SECRET` | JWT 签名密钥（建议 32 位以上随机串） | `change-me-...` |
| `MYSQL_DATABASE` | 数据库名 | `deepseek_chat` |
| `MYSQL_USER` | 数据库用户 | `deepseek` |
| `MYSQL_PASSWORD` | 数据库密码 | `deepseek` |
| `MYSQL_ROOT_PASSWORD` | MySQL root 密码 | `rootpass` |

> `.env` 已被 `.gitignore` 忽略，不会提交到仓库。不要把 API Key 写进前端代码或任何入库文件。

## 本地开发

### 后端

需要 Python 3.12 与本地 MySQL（默认连接 `mysql+pymysql://deepseek:deepseek@localhost:3306/deepseek_chat`，可通过 `backend/.env` 覆盖，参考 `backend/.env.example`）。

```bash
cd backend
python -m venv .venv
# Windows Git Bash:
source .venv/Scripts/activate
# macOS / Linux:
# source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env    # 填写 DEEPSEEK_API_KEY 与数据库连接
uvicorn app.main:app --reload --port 8000
```

运行测试（使用 SQLite 临时库与 mock 上游，无需 API Key）：

```bash
cd backend
python -m pytest -q
```

### 前端

需要 Node 22+。

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173，/api 代理到 http://localhost:8000
npm test           # Vitest 单元测试
npm run build      # 类型检查 + 生产构建
```

## 接口概览

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/auth/register` | 注册并返回 token |
| POST | `/api/auth/login` | 登录 |
| GET | `/api/auth/me` | 当前用户 |
| GET/POST | `/api/conversations` | 会话列表 / 新建会话 |
| PATCH/DELETE | `/api/conversations/{id}` | 重命名 / 删除会话 |
| GET | `/api/conversations/{id}/messages` | 会话历史消息 |
| POST | `/api/chat` | SSE 流式对话（`meta`/`reasoning`/`content`/`search`/`annotations`/`done`/`error` 事件） |
| GET | `/api/health` | 健康检查 |

详细契约见 [设计文档](docs/superpowers/specs/2026-12-23-deepseek-chat-design.md)。

## Gitflow

- `main`：受保护分支，只接受 PR 合并；禁止本地提交与直接推送。
- `dev`：集成分支，所有功能合并到此。
- `feature/<slug>`：每个任务从 `dev` 切出，完成后 `--no-ff` 合并回 `dev` 并删除。

本地保护 hooks 已纳入仓库（`scripts/hooks/`），首次克隆后启用：

```bash
git config core.hooksPath scripts/hooks
```

## 文档

- 规格设计：[docs/superpowers/specs/2026-12-23-deepseek-chat-design.md](docs/superpowers/specs/2026-12-23-deepseek-chat-design.md)
- 实现计划：[docs/superpowers/plans/2026-12-23-deepseek-chat.md](docs/superpowers/plans/2026-12-23-deepseek-chat.md)
