# DeepSeek 聊天页面 — 设计文档

- 日期：2026-12-23
- 状态：待评审
- 计划文档：`docs/superpowers/plans/2026-12-23-deepseek-chat.md`

## 1. 背景与意图

这是一个考核作业：用 vibe coding 方式开发一套 DeepSeek 聊天页面。验收由两张评分表组成：

| 开发规范（50 分） | 分值 | 开发任务（50 分） | 分值 |
|---|---|---|---|
| React 前端 + FastAPI 后端 + MySQL，分别初始化与配置 | 5 | 所有功能运行正常，无报错无 bug | 5 |
| 产出规格设计文档、计划文档 | 5 | 登录、注册 | 10 |
| 合理的 gitflow 且 Agent 严格遵守（main / dev / feature） | 10 | Markdown 流式渲染输出 | 5 |
| 完成后推送 dev，提 PR 合并到 main | 10 | 深度思考 | 10 |
| 远程仓库 main 禁止删除、禁止直接推送，只能 PR 合并 | 5 | 联网搜索 | 10 |
| Docker 容器化部署 | 5 | 会话管理（列表、新建、删除、重命名） | 5 |
| AI 生成前后端 Dockerfile | 5 | 模型切换（Flash / V4 Pro） | 5 |
| docker compose 编排前端、后端、数据库三个容器 | 5 | | |

**为什么这样做**：这是作业，第一优先级是每一项评分点都真实可用、可现场演示、可复现；其次是工程整洁、后续方便扩展。因此所有"深度思考 / 联网搜索 / 模型切换"都必须真实调用 DeepSeek 官方 API，不允许做成假开关。

## 2. 目标、非目标、反目标

**目标**
- 一套可用的 Web 聊天应用：注册登录后可以新建/切换/重命名/删除会话，在会话里流式对话；回答以 Markdown 实时渲染；可开深度思考（展示思考过程）；可开联网搜索（展示搜索过程与来源）；可在 Flash 与 V4 Pro 间切换。
- 严格的 gitflow 历史：`main` 只接受 PR 合并，`dev` 为集成分支，每个任务都在独立的 `feature/*` 分支完成并合回 `dev`。
- `docker compose up --build` 一条命令拉起前端、后端、MySQL 三个容器，浏览器可访问并完成端到端对话。

**非目标（明确不做）**
- 邮箱验证、找回密码、refresh token、多设备会话同步。
- 文件上传/解析、语音、图片生成、AI 自动生成标题。
- 修改系统提示词（system prompt）或让用户自定义 Prompt。
- 多语言、移动端 App、管理后台。
- 原生正文内引用角标注入（见 §5 决策 12）。
- 参考图中的"复制/重新生成"按钮、余额展示、更换 API Key（视觉风格对齐即可，这些非评分功能不做）。

**反目标（做了就算失败）**
- 向 `main` 直接 commit / push，或在本地修改 `main`。
- 跳过 PR 合并到 `main`；远程 `main` 未设保护。
- 把 `DEEPSEEK_API_KEY` 写进前端代码或提交进仓库。
- 用假数据、假延迟伪装深度思考或联网搜索。
- 引入需要额外第三方搜索 API Key 的方案。

## 3. 已确认的外部事实（DeepSeek 官方 API，2026-12 查证）

- Base URL：`https://api.deepseek.com`；对话接口 `POST /chat/completions`（OpenAI 兼容，流式 SSE）。
- 模型 ID（官方当前）：
  - `deepseek-flash` → 界面显示为 **Flash**（V4.1 Flash）
  - `deepseek-v4-pro` → 界面显示为 **V4 Pro**
- 思考模式：请求顶层参数 `{"thinking": {"type": "enabled" | "disabled"}}`。默认开启，effort 默认 `high`。流式下思维链通过 `delta.reasoning_content` 输出，正文在 `delta.content`；两者同层级。**请求携带 `tools` 时**，历史 assistant 消息的 `reasoning_content` 应原样回传并会并入上下文；不带 `tools` 时传了也会被忽略。思考模式不支持 `temperature` / `presence_penalty` / `frequency_penalty`。
- 联网搜索：官方**服务端工具**，`tools: [{"type": "deepseek_web_search"}]`，搜索在服务端完成，客户端不需要实现工具调用循环。**官方要求使用 `deepseek-flash` 模型**。`tool_choice` 不能指定它为 required / named。思考开启时自动成为"深度思考搜索"，关闭时是普通联网搜索。
  - 流式扩展：choice 上与 `delta` 并列的 `server_tool_event`，类型 `step_reasoning_done` / `call_started` / `call_completed`（含 `action`、`status`、`sources`、`page`、`error`）。一个 chunk 最多带一个事件。
  - 最后一个带 `finish_reason` 的 chunk 的 `delta` 中一次性给出完整 `server_tool_calls` 与 `annotations`（`url_citation`：`url`、`title`、`start_index`、`end_index`）。
  - 多轮对话：把 assistant 消息连同 `server_tool_calls` 原样回传；`annotations` 仅用于展示。
  - 计费：只按模型 token 计费，服务端搜索/抓取不计费。
- 常见错误：`tool_choice` 指定联网工具 → 400；声明联网工具的同时传 `web_search_options` → 400；流开始后失败时 HTTP 仍是 200，但最后出现带 `error` 的 chunk 且之后没有 `[DONE]`。

参考：
- https://api-docs.deepseek.com/zh-cn/guides/thinking_mode/
- https://api-docs.deepseek.com/zh-cn/guides/web_tools/
- https://api-docs.deepseek.com/zh-cn/guides/build_a_chatbot.md

## 4. 约束与前置条件

**运行/开发环境**
- 开发机：Windows 11 + Git Bash；Docker Desktop。
- 后端：Python 3.12（镜像 `python:3.12-slim`）。
- 前端：Node 22（镜像 `node:22-alpine`）+ nginx（`nginx:alpine`）。
- 数据库：MySQL 8.4，字符集 `utf8mb4`。

**必须由用户提供 / 操作的前置条件（开始实施前）**
1. `DEEPSEEK_API_KEY`：官方 API Key，只通过 `.env` / 环境变量注入，绝不入库。
2. GitHub 仓库（建议名 `deepseek-chat` 或沿用作业仓库名），由用户在 GitHub 网页创建并**带上初始 README 提交**——这样 `main` 分支一开始就存在，且 Agent 从未向 `main` 提交过任何内容。当前目录的 `.git` 无任何提交，将以 `origin/main` 为基础切出 `dev`。
3. 在 GitHub 仓库 `Settings → Branches → Branch protection rules` 为 `main` 配置：Require a pull request before merging；勾选 Do not allow bypassing the above settings；Allow force pushes 关闭；Allow deletions 关闭。（本机未安装 `gh`，此步在网页完成；PR 也在网页创建。）
4. 本地 hooks 通过 `git config core.hooksPath scripts/hooks` 启用，阻止在 `main` 上 commit 或向 `main` push。

**默认假设（如与实际情况不符请直接指出）**
- GitHub 仓库设为 **public**：免费账户即可对 `main` 配置分支保护规则，且评分方可直接查验保护规则与 PR 记录。
- 最终验收方式是**本地** `docker compose up --build`（评审方自带 `DEEPSEEK_API_KEY`），不要求交付远端服务器实例。
- `DEEPSEEK_API_KEY` 在联调阶段提供；自动化测试全部基于官方文档约定的响应格式构造 fixture，不依赖真实网络；拿到 Key 后的真实接口冒烟属于最终验收（§13 手工验收）。
- 开发中若真实响应结构与文档样例不一致，以真实抓包为准修正解析器与 fixture（改动局限于 `services/deepseek.py` 与相关测试、前端搜索展示）。

**工程约束**
- 所有任务必须在 `dev` 切出的 `feature/<slug>` 分支开发，完成后 `--no-ff` 合并回 `dev` 并删除该 feature 分支；禁止在 `main` 上任何操作。
- 文档、代码、测试、Docker 配置全部入库；`docs/superpowers/` 下保留设计与计划文档。
- 运行时配置全部走环境变量（`.env.example` 入库，`.env` 忽略）。

## 5. 方案与关键决策

| # | 决策 | 备选 | 选择与理由 |
|---|---|---|---|
| 1 | 后端调用 DeepSeek 上游 | (a) `httpx` 直接流式请求 (b) `openai` Python SDK | **选 (a)**。需要完整掌控 `server_tool_event`、`annotations`、流中 `error` chunk；`httpx.MockTransport` 可零网络单测。SDK 对扩展字段只给 `model_extra`，且 `thinking` 要走 `extra_body`，耦合新版 SDK 不划算。 |
| 2 | 前端消费 SSE | (a) `fetch` + `ReadableStream` (b) `EventSource` | **选 (a)**。需要 POST、`Authorization` 请求头和 `AbortController`；`EventSource` 只能 GET、不能带自定义头。 |
| 3 | 认证 | (a) JWT Bearer，存 `localStorage` (b) Cookie Session | **选 (a)**。前后端分离 + Docker 同源代理下最简单、无 CORS cookie 配置；单一 access token 有效期 7 天，不做 refresh/找回密码。 |
| 4 | 前端样式与 Markdown | (a) Tailwind CSS v4 + 自建组件 (b) Ant Design | **选 (a)**。聊天布局组件少，Tailwind 直接贴近 DeepSeek 风格、依赖小。Markdown 用 `react-markdown` + `remark-gfm` + `rehype-highlight`，**不开启 raw HTML**，天然防 XSS。 |
| 5 | 联网搜索实现 | (a) 官方内置 `deepseek_web_search` 服务端工具 (b) 后端接第三方搜索 API 注入上下文 | **选 (a)**。无需额外 Key，官方原生来源与事件，符合"官方 API"要求。 |
| 6 | V4 Pro 与联网搜索的冲突 | 官方联网工具要求 `deepseek-flash`。 (a) 前端互斥：打开联网搜索自动切到 Flash 并锁定模型选择；后端校验 `search=true` 且模型非 Flash 时返回 400 (b) 后端静默改用 Flash (c) 直接报错 | **选 (a)**。行为可见且可预期，不欺骗用户，后端仍有防御。 |
| 7 | 深度思考 / 联网搜索开关默认值 | — | 两个开关**默认关闭**；每轮请求按当前开关值传参，不跨轮记忆。模型选择按会话记忆（`conversations.model`），每条消息记录实际使用的模型与开关，便于历史回放与多轮历史重建。 |
| 8 | 会话标题 | (a) 首条用户消息截取前 30 字符 (b) 调模型生成标题 | **选 (a)**。无额外调用与成本；可手动重命名（1–100 字符）。 |
| 9 | 数据库建表/迁移 | (a) 启动时 `Base.metadata.create_all()` (b) Alembic | **选 (a)**。作业规模，单次建表足够；测试用 SQLite 内存库。 |
| 10 | 测试 | — | 后端 `pytest` + SQLite 内存库 + `httpx.MockTransport` 模拟上游；前端 `Vitest` + React Testing Library + mock `fetch`；最终用 `docker compose` 做手工验收清单（§13）。 |
| 11 | 思考过程展示 | — | 助手消息上方折叠面板：流式思考时展开并实时渲染，正文开始/完成后默认收起；正文开始后仍可展开查看。 |
| 12 | 引用展示 | (a) 回答下方"参考来源"去重链接列表 (b) 在正文注入角标 | **选 (a)**。(b) 需要用 Unicode 码点索引切割 Markdown 文本，易破坏渲染且非评分项；(a) 满足"联网搜索"展示需求。 |

## 6. 整体架构与仓库结构

```
Browser (React SPA)
   │  HTTP  /api/*（同源，无跨域）
   ▼
nginx（frontend 容器，8080:80）
   ├── 静态文件：前端 dist（SPA fallback → /index.html）
   └── /api/ 反向代理（关闭缓冲）→ backend:8000
                                     │
                                     ▼
                              FastAPI（backend 容器）
                                ├── SQLAlchemy → MySQL（db 容器，3306）
                                └── httpx 流式 POST → https://api.deepseek.com/chat/completions
```

仓库结构（实施时可按需微调，责任边界不变）：

```
.
├── backend/
│   ├── app/
│   │   ├── main.py              # 应用装配、CORS、启动建表、/api/health
│   │   ├── config.py            # pydantic-settings 读取环境变量
│   │   ├── database.py          # engine / SessionLocal / Base / get_db
│   │   ├── models.py            # User / Conversation / Message
│   │   ├── schemas.py           # Pydantic 请求/响应模型
│   │   ├── security.py          # bcrypt 密码哈希、JWT 签发/校验
│   │   ├── deps.py              # get_current_user
│   │   ├── routers/
│   │   │   ├── auth.py          # 注册/登录/当前用户
│   │   │   ├── conversations.py # 会话 CRUD + 消息列表
│   │   │   └── chat.py          # POST /api/chat（SSE 流）
│   │   └── services/
│   │       ├── deepseek.py      # 上游请求构造、流式解析（无 DB 依赖）
│   │       └── sse.py           # SSE 事件序列化
│   ├── tests/                   # pytest
│   ├── requirements.txt
│   ├── Dockerfile
│   ├── .dockerignore
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── main.tsx / App.tsx / index.css
│   │   ├── api/                 # client.ts（fetch 封装、SSE 读取）、types.ts
│   │   ├── context/AuthContext.tsx
│   │   ├── pages/               # LoginPage / RegisterPage / ChatPage
│   │   ├── components/          # Sidebar、ConversationItem、MessageList、MessageItem、
│   │   │                        # MarkdownRenderer、ThinkingBlock、SearchSteps、ChatInput 等
│   │   └── lib/                 # 流式文本批处理等纯函数
│   ├── Dockerfile
│   ├── nginx.conf
│   ├── .dockerignore
│   └── (Vite/TS/Tailwind/Vitest 配置)
├── docs/superpowers/{specs,plans}/
├── scripts/hooks/{pre-commit,pre-push}
├── docker-compose.yml
├── .env.example
├── .gitignore
└── README.md
```

## 7. 数据模型（MySQL，utf8mb4）

**users**
| 字段 | 类型 | 约束 |
|---|---|---|
| id | BIGINT | PK, AUTO_INCREMENT |
| username | VARCHAR(32) | UNIQUE, NOT NULL |
| password_hash | VARCHAR(100) | NOT NULL（bcrypt） |
| created_at | DATETIME | NOT NULL, 默认当前时间 |

**conversations**
| 字段 | 类型 | 约束 |
|---|---|---|
| id | BIGINT | PK, AUTO_INCREMENT |
| user_id | BIGINT | FK → users.id, ON DELETE CASCADE, NOT NULL |
| title | VARCHAR(100) | NOT NULL, 默认 `新对话` |
| model | VARCHAR(32) | NOT NULL, 默认 `deepseek-flash` |
| created_at / updated_at | DATETIME | NOT NULL；列表按 updated_at 降序 |

索引：`(user_id, updated_at)`。

**messages**
| 字段 | 类型 | 约束 |
|---|---|---|
| id | BIGINT | PK, AUTO_INCREMENT |
| conversation_id | BIGINT | FK → conversations.id, ON DELETE CASCADE, NOT NULL, 索引 |
| role | VARCHAR(16) | NOT NULL，`user` / `assistant` |
| content | MEDIUMTEXT | NOT NULL，默认空串 |
| reasoning_content | MEDIUMTEXT | NULL |
| annotations | JSON | NULL（`url_citation` 列表） |
| server_tool_calls | JSON | NULL（原样保存，用于多轮回传） |
| model | VARCHAR(32) | NULL（用户消息为 NULL） |
| thinking | BOOLEAN | NOT NULL 默认 false |
| search | BOOLEAN | NOT NULL 默认 false |
| finish_reason | VARCHAR(32) | NULL |
| created_at | DATETIME | NOT NULL |

注意：MySQL 的 `updated_at` 用应用层赋值，不依赖 `ON UPDATE`，以便 SQLite 测试一致。

## 8. 接口契约

统一前缀 `/api`。除注册/登录外均需 `Authorization: Bearer <token>`。资源不存在或不属于当前用户一律返回 `404 {"detail": "Not found"}`（不泄露存在性）。错误响应统一 `{"detail": "中文错误信息"}`。

### 8.1 认证
| 方法/路径 | 请求体 | 成功响应 |
|---|---|---|
| POST `/api/auth/register` | `{username, password}` | 201 `{access_token, token_type: "bearer", user: {id, username}}` |
| POST `/api/auth/login` | `{username, password}` | 200 同上 |
| GET `/api/auth/me` | — | 200 `{id, username}` |

校验：username 3–32 位，`^[A-Za-z0-9_]+$`；password 6–72 位；注册重名返回 409；登录失败返回 401 `用户名或密码错误`。注册成功即返回 token（自动登录）。JWT：HS256，`sub` 为用户 id 字符串，`exp` 7 天，密钥 `JWT_SECRET`。

### 8.2 会话管理
| 方法/路径 | 请求体 | 成功响应 |
|---|---|---|
| GET `/api/conversations` | — | 200 `[{id, title, model, created_at, updated_at}]`，按 updated_at 降序 |
| POST `/api/conversations` | `{model?}`（默认 `deepseek-flash`） | 201 `{id, title: "新对话", model, created_at, updated_at}` |
| PATCH `/api/conversations/{id}` | `{title}`（去首尾空白后 1–100 字符） | 200 会话对象 |
| DELETE `/api/conversations/{id}` | — | 204 |
| GET `/api/conversations/{id}/messages` | — | 200 `[{id, role, content, reasoning_content, annotations, model, thinking, search, created_at}]` 按 id 升序 |

### 8.3 聊天流式接口
`POST /api/chat`，请求体：
```json
{"conversation_id": 1, "content": "你好", "model": "deepseek-flash", "thinking": false, "search": false}
```
校验：`content` 去空白后 1–32000 字符；`model ∈ {"deepseek-flash", "deepseek-v4-pro"}`；`search=true` 时模型必须是 `deepseek-flash`，否则 400 `联网搜索仅支持 Flash 模型`。校验失败在建立 SSE 之前以普通 JSON 错误返回。

成功响应：`200 text/event-stream`（`Cache-Control: no-cache`、`X-Accel-Buffering: no`、`Connection: keep-alive`）。事件以 `event: <name>\ndata: <json>\n\n` 发送：

| event | data | 说明 |
|---|---|---|
| `meta` | `{conversation_id, user_message_id, title}` | 首个事件；若自动生成标题会更新 |
| `reasoning` | `{delta}` | 思维链增量 |
| `content` | `{delta}` | 正文增量 |
| `search` | 原样 `server_tool_event` 对象（`type`: `step_reasoning_done` / `call_started` / `call_completed`） | 搜索过程 |
| `annotations` | `{items: [{url, title, start_index, end_index}]}` | 回答完成后发送（若有） |
| `done` | `{message_id, finish_reason, usage}` | 助手消息落库后发送 |
| `error` | `{message}` | 上游 4xx、流中 error chunk、网络异常；发送后结束流 |

行为约定：
- 请求进入时先保存用户消息；若会话标题仍为 `新对话`，设为 `content` 去空白后的前 30 个字符，并更新会话 `updated_at`。
- 流结束后保存助手消息（含 `reasoning_content`、`annotations`、`server_tool_calls`、`finish_reason`），再发 `done`。上游报错且没有任何正文时**不保存**空的助手消息；有部分正文/思考时保存已生成部分并发 `error`。
- 客户端断开（`AbortController` / 关页）：后端取消上游请求；若已有部分正文或思考则保存，`finish_reason="cancelled"`；不发送任何事件。
- 前端同一会话正在生成时禁用再次发送（单流）。

### 8.4 健康检查
`GET /api/health` → 200 `{"status": "ok"}`（不校验数据库；供容器/冒烟使用）。

## 9. 上游 DeepSeek 请求映射

请求 `POST {DEEPSEEK_BASE_URL}/chat/completions`（默认 `https://api.deepseek.com`），头 `Authorization: Bearer {DEEPSEEK_API_KEY}`。

请求体：
```json
{
  "model": "deepseek-flash",
  "messages": [ ... ],
  "stream": true,
  "thinking": {"type": "enabled"}
}
```
- `thinking.type`：开关开 → `enabled`，关 → `disabled`（必须显式传，因为上游默认开启）。
- `search=true` 时追加 `"tools": [{"type": "deepseek_web_search"}]`；`search=false` 不传 `tools`。
- 不传 `temperature` / `top_p` / `tool_choice` / `web_search_options`。

历史消息重建（从 DB 按 id 升序）：
- 用户消息：`{role: "user", content}`。
- 助手消息：`{role: "assistant", content}`，若 `reasoning_content` 非空则带上 `reasoning_content`（无 `tools` 时上游会忽略；有 `tools` 时必须回传），若 `server_tool_calls` 非空则原样带上 `server_tool_calls`。
- 当前用户消息放在最后，已包含在上述重建中（先落库再重建）。

流式响应解析（`deepseek.py` 纯函数/类，不碰 DB）：
- 逐行解析 `data: {...}`，遇到 `data: [DONE]` 结束。
- chunk 含顶层 `error` → 产出错误事件。
- `choices[0].delta.reasoning_content` → 思考增量；`delta.content` → 正文增量。
- `choice.server_tool_event` → 搜索事件。
- 最终 chunk `delta.annotations` / `delta.server_tool_calls` → 捕获。
- 记录 `finish_reason` 与 `usage`（若有）。
- HTTP 状态非 200 → 读取响应体 `error.message` 映射为可读错误（如 401 → `DeepSeek API Key 无效`，402 → `DeepSeek 账户余额不足`，429 → `请求过于频繁，请稍后重试`，其余 `DeepSeek 接口错误：{message}`）。
- 上游流超时：连接超时 10s，读取超时 300s。

上游扩展字段的确切结构（官方文档样例，`services/deepseek.py` 与测试 fixture 按此构造）：

```jsonc
// choice.server_tool_event（流式过程中的事件，每次只带一个）
{"type": "step_reasoning_done", "step": 0}
{"type": "call_started", "step": 0, "call": {
  "index": 0, "id": "srvtoolu_s_01_...", "type": "deepseek_web_search", "kind": "search",
  "action": {"type": "search", "queries": ["...", "..."]}, "status": "pending"
}}
{"type": "call_completed", "step": 0, "call": {
  "index": 0, "id": "srvtoolu_s_01_...", "type": "deepseek_web_search", "kind": "search",
  "action": {"type": "search", "queries": ["..."]}, "status": "completed",
  "sources": [{"type": "url", "url": "https://...", "title": "...", "snippet": "...",
               "site_name": "...", "site_icon": "...", "published_at": "..."}]
  // 失败时： "status": "failed", "error": {"code": "..."}
}}
// action 的其他形态：{"type": "open_page", "url": "..."}、{"type": "find_in_page", "url": "...", "pattern": "..."}
// kind 取值：search / deep_search / read_link / image_search / deep_image_search

// 最后带 finish_reason 的 chunk 中 delta 携带：
"annotations": [{"type": "url_citation", "url_citation": {"url": "https://...", "title": "...",
  "start_index": 0, "end_index": 10}}]
"server_tool_calls": [{"index": 0, "reasoning_content": "", "calls": [...原样保存用于多轮回传...]}]
```

后端把 `url_citation` 展平为 `{url, title, start_index, end_index}` 后存入 `messages.annotations` 并发送 `annotations` 事件；`server_tool_calls` 原样 JSON 存入 DB。

## 10. 前端页面与交互

**视觉风格**：整体参照 DeepSeek 官方网页聊天界面（浅灰侧边栏 + 纯白主区域 + 居中对话列 + 底部圆角输入卡片），清爽、留白充足、蓝色为强调色。不引入重型 UI 组件库，用 Tailwind 自建贴近该风格的组件。

路由：`/login`、`/register` 为公开页；`/` 受保护（无 token 重定向 `/login`）。登录/注册成功后跳 `/`。

布局示意：
```
┌────────────────┬──────────────────────────────────────────────┐
│ ┌────────────┐ │                                              │
│ │ + 新建对话  │ │        上午：翠湖公园……（助手回复，纯文本     │
│ └────────────┘ │        整宽、无气泡，Markdown 流式渲染）       │
│ ▸ 昆明三天旅游 │        下午：……                                │
│   规划  ✎ 🗑   │                                               │
│ ─────────────  │                    ┌──────────────────────┐  │
│ 用户名  [退出] │                    │ 用户消息（右侧浅蓝气泡）│  │
│                │                    └──────────────────────┘  │
│                │   ┌───────────────────────────────────────┐ │
│                │   │ 给 DeepSeek 发送消息                    │ │
│                │   │ (深度思考) (联网搜索)   [模型 ▾]  [↑]   │ │
│                │   └───────────────────────────────────────┘ │
└────────────────┴──────────────────────────────────────────────┘
```

样式规范（对应参考图）：
- **侧边栏**：宽约 260px，背景浅灰（`bg-gray-50`/`#f9fafb`），右侧细分隔线。顶部是整宽白色圆角描边按钮「+ 新建对话」。会话项为圆角条（`rounded-lg`，内边距适中），选中态浅灰底（`bg-gray-200`），悬停显示重命名/删除图标按钮。底部固定显示用户名与「退出」文字按钮（替代参考图的"余额/更换 API Key"，本项目无此功能）。
- **主区域**：纯白背景。对话列居中，最大宽度约 768px。助手消息整宽、无气泡、无头像，直接渲染 Markdown，行距舒适；消息下方可选显示操作按钮（本期不做"复制/重新生成"）。用户消息右对齐，浅蓝底圆角气泡（`bg-blue-50`/`#eff6ff`，`rounded-2xl`，最深色文字）。
- **输入卡片**：与对话列同宽居中，白色圆角卡片（`rounded-2xl`、细边框、轻阴影）。上部为无边框多行 textarea，placeholder 为「给 DeepSeek 发送消息」；底部一行左侧为两个 pill 开关「深度思考」「联网搜索」（圆角全包，未选中白底灰边，选中蓝字浅蓝底＋蓝边，带小图标），右侧为模型选择 pill（显示 `DeepSeek-V4.1-Flash` / `DeepSeek-V4-Pro`）与圆形蓝色发送按钮（`↑` 图标；生成中变为方形"停止"图标，输入为空时发送按钮置灰不可用）。
- **字体与配色**：无衬线系统字体；正文深灰（`text-gray-800`），辅助文字浅灰；主强调色蓝色（`blue-600`）；错误条浅红底红字。

交互规则：
- **认证**：表单前端校验（用户名格式、密码长度、两次密码一致），提交后按钮 loading；401/409/网络错误在表单内显示后端 `detail`。`client.ts` 收到任意接口的 401 时清空 token 并跳 `/login`。登录/注册页沿用同一套简洁蓝白风格（居中卡片）。
- **会话列表**：加载时 `GET /api/conversations`，若存在会话默认选中第一个（最新）。悬停/常显操作按钮：重命名（行内输入框，回车/失焦保存，Esc 取消）、删除（确认对话框，确认后 `DELETE`，若是当前会话则清除选中并回到空状态）。「新建对话」调用 `POST /api/conversations`，置顶选中并聚焦输入框。空状态显示欢迎语与输入框。
- **发送**：点击发送或 Enter（Shift+Enter 换行）。选中的会话为空时先 `POST /api/conversations` 再发。请求期间禁用输入框、发送按钮变为"停止"；停止调用 `AbortController.abort()`，本地把当前助手消息标记为"已停止"并恢复输入。新对话/切换会话时忽略旧流的迟到事件。
- **流式渲染**：用 `fetch` 读取 `response.body`，按 `\n\n` 分块解析 `event:`/`data:`。增量先写入 `requestAnimationFrame` 批处理缓冲区，再更新 React state（降低高频重渲染）。助手消息渲染为 Markdown（GFM 表格/列表/代码块，代码高亮，`<pre>` 可横向滚动）。
- **深度思考**：pill 开关（`aria-pressed`）开启时，流式思考增量实时显示在折叠面板（展开状态，标题"深度思考中…"）；正文开始后标题变为"已深度思考"，默认收起；面板内 Markdown 渲染。开关关闭时无思考事件、不显示面板。
- **联网搜索**：pill 开关（`aria-pressed`）开启时，`search` 事件驱动搜索步骤条："正在搜索：query" / "已打开：url" / "已搜索 N 个来源"；`annotations` 在回答下方渲染"参考来源"（按 URL 去重，target=_blank）。搜索失败（call `status: failed`）显示"搜索失败，已基于模型知识回答"。
- **模型切换**：输入栏模型下拉：`DeepSeek-V4.1-Flash`（值 `deepseek-flash`）与 `DeepSeek-V4-Pro`（值 `deepseek-v4-pro`）。选中值用于下一条消息并随请求更新会话 model；切换会话时恢复该会话保存的 model。打开"联网搜索"时若当前为 V4 Pro 则自动切回 Flash，模型下拉禁用并提示"联网搜索仅支持 Flash 模型"；关闭联网搜索后恢复可选。
- **错误处理**：`error` 事件在消息流内显示红色错误条，保留已生成内容（若有），恢复输入区可用。网络断开同样处理。SSE 解析遇到未知 event 名静默忽略。

## 11. 部署设计

**backend/Dockerfile**：`python:3.12-slim`；非 root 用户可选；`pip install --no-cache-dir -r requirements.txt`；`EXPOSE 8000`；`CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]`。

**frontend/Dockerfile**：多阶段。`node:22-alpine` 构建（`npm ci` + `npm run build`）→ `nginx:alpine` 拷贝 `dist` 与 `nginx.conf`；`EXPOSE 80`。

**frontend/nginx.conf 要点**：
- `location / { try_files $uri $uri/ /index.html; }`
- `location /api/ { proxy_pass http://backend:8000; proxy_http_version 1.1; proxy_set_header Connection ""; proxy_buffering off; proxy_cache off; proxy_read_timeout 600s; }`
- 透传 `Host` / `X-Real-IP` / `X-Forwarded-For`。

**docker-compose.yml**（根目录）三个服务：
| 服务 | 镜像/构建 | 端口 | 关键配置 |
|---|---|---|---|
| `db` | `mysql:8.4` | 仅内部 3306（可映射 3306 便于调试） | `MYSQL_DATABASE`、`MYSQL_USER`、`MYSQL_PASSWORD`、`MYSQL_ROOT_PASSWORD`；命名卷 `mysql_data:/var/lib/mysql`；healthcheck `mysqladmin ping -h 127.0.0.1 -u$$MYSQL_USER -p$$MYSQL_PASSWORD` |
| `backend` | `build: ./backend` | `8000:8000` | `DEEPSEEK_API_KEY`、`DEEPSEEK_BASE_URL`、`JWT_SECRET`、`DATABASE_URL`（`mysql+pymysql://...@db:3306/deepseek_chat?charset=utf8mb4`）；`depends_on: db (condition: service_healthy)` |
| `frontend` | `build: ./frontend` | `8080:80` | `depends_on: backend` |

- 根 `.env.example` 列出：`DEEPSEEK_API_KEY`、`DEEPSEEK_BASE_URL=https://api.deepseek.com`、`JWT_SECRET`、`MYSQL_DATABASE=deepseek_chat`、`MYSQL_USER`、`MYSQL_PASSWORD`、`MYSQL_ROOT_PASSWORD`。compose 通过 `${VAR}` 插值并写入各服务环境变量。
- 后端启动时对建表操作做有限重试（数据库健康检查虽已等待，仍防御性重试 5 次、间隔 2s）。
- 验收命令：`docker compose up -d --build` → `http://localhost:8080` 打开注册并完成一次带思考/搜索的对话；`curl http://localhost:8000/api/health`。

## 12. Gitflow、远程仓库与协作规范

**分支模型**
- `main`：受保护，只接受 PR 合并。Agent 不在本地 checkout、不 commit、不 push。本地仓库不建立跟踪提交。
- `dev`：集成分支，从 `origin/main` 创建，所有 feature 合并到此。
- `feature/<slug>`：每个任务从当时的 `dev` 创建；完成后 `git merge --no-ff feature/<slug>` 合回 `dev`，删除 feature 分支。

**本地强保护**
- `scripts/hooks/pre-commit`：若当前分支为 `main` 则拒绝提交并提示。
- `scripts/hooks/pre-push`：若推送 refspec 目标为 `refs/heads/main` 或当前分支为 `main` 则拒绝推送。
- 启用：`git config core.hooksPath scripts/hooks`（在 feature/repo-bootstrap 首次提交后执行即可生效，因为提交本身在 feature 分支上）。

**任务到分支的映射**（详见计划文档）
`feature/repo-bootstrap` → `feature/design-docs` → `feature/backend-init` → `feature/backend-auth` → `feature/backend-conversations` → `feature/backend-deepseek-client` → `feature/backend-chat-sse` → `feature/frontend-init` → `feature/frontend-auth` → `feature/frontend-conversations` → `feature/frontend-chat-stream` → `feature/frontend-thinking` → `feature/frontend-model-switch` → `feature/frontend-search` → `feature/frontend-docker` → `feature/backend-docker` → `feature/docker-compose` →（dev 集成验收）→ push dev → PR `dev → main`。

（模型切换排在联网搜索之前：搜索开关的"锁定 Flash"规则依赖模型选择状态。）

**提交信息**：Conventional Commits（`feat:`、`fix:`、`test:`、`docs:`、`chore:`、`build:`），每条提交只包含一个逻辑变更。

**远程配置（用户操作清单）**
1. 新建 GitHub 仓库并初始化 README（`main` 已有初始提交）。
2. `main` 分支保护：Require PR before merging、Do not allow bypassing the above settings、禁止 force push、禁止删除。
3. 本地 `git remote add origin <url>`、`git fetch origin`、`git switch -c dev origin/main`。
4. 完成后 `git push -u origin dev`，在 GitHub 网页创建 `dev → main` 的 PR 并合并（合并方式用 Merge commit 或 Squash 均可，推荐 Merge commit）。

**首次入库顺序**：`feature/repo-bootstrap` 包含 `.gitignore`、`README.md` 骨架、hooks 脚本，合并到 `dev`；随后 `feature/design-docs` 提交本文档与计划文档并合并到 `dev`。

## 13. 测试策略与验收矩阵

**后端自动化（pytest）**
- 认证：注册成功返回 token 且密码以哈希存储；重名 409；非法用户名/弱密码 422；登录成功/密码错误 401；`/me` 带 token 200、无/坏 token 401。
- 会话：增删改查、列表排序、用户间隔离（B 用户访问 A 的会话/消息 → 404）、重命名校验、删除级联删除消息。
- 上游客户端（MockTransport）：构造请求体（thinking 开关、tools 开关、历史 reasoning_content 与 server_tool_calls 回传）；解析 reasoning/content 增量、server_tool_event、最终 annotations/server_tool_calls、流中 error、非 200 错误映射、`[DONE]`。
- 聊天 SSE 接口：用 mock 上游驱动，断言 SSE 事件顺序与内容、用户消息与助手消息落库、标题自动生成、`search=true` + Pro → 400、报错不落空消息、客户端断开保存部分内容。

**前端自动化（Vitest + RTL）**
- `client.ts`：401 清 token；SSE 解析器对分片/多事件/未知事件的处理。
- 认证页：校验提示、成功跳转、错误展示。
- 会话侧边栏：渲染列表、新建、重命名行内保存、删除确认、切换。
- 聊天界面：流式 Markdown 渲染（含代码块/列表）、思考面板展开收起、搜索步骤与来源、模型下拉与联网搜索互斥、发送中防重复提交、错误条展示。

**手工端到端验收矩阵（Docker Compose 起服务后逐项勾选）**
1. 注册新用户 → 自动登录进入聊天页；退出后登录；错误密码有提示。
2. 新建会话 → 出现在侧边栏顶部；重命名生效并持久化（刷新后仍在）；删除会话后消失；切换到旧会话能看到历史消息。
3. 发送消息 → 回答流式出现、Markdown 正确渲染（列表/表格/代码块）。刷新页面后历史完整。
4. 开启深度思考 → 出现思考过程并流式更新，正文随后流式输出；关闭后无思考面板。
5. 开启联网搜索 → 出现搜索步骤与来源链接；关闭后再问时无搜索。
6. 切换 V4 Pro → 新消息使用 V4 Pro（观察响应/日志）；切回 Flash 正常；联网搜索开启时自动锁定 Flash。
7. 重启容器后数据仍在（MySQL 卷持久化）。
8. 用 `git log --graph --all` 检查：`main` 只有合并提交；每个 feature 分支从 dev 切出并合回 dev；远程 main 保护设置截图/检查。

## 14. 风险与边界情况

- **nginx 缓冲**：SSE 必须关闭 `proxy_buffering` 且后端返回 `X-Accel-Buffering: no`，否则前端会一次性收到全部输出。验收第 3 条专门验证。
- **MySQL 启动时序**：`depends_on` 的 healthcheck condition 等待数据库就绪；后端建表再加有限重试。
- **上游错误码**：401（Key 无效）、402（余额不足）、429（限流）、400（参数/内容审核）都要转成中文提示，不能把上游原始 JSON 直接甩给前端；流中 `error` chunk 按错误处理。
- **V4 Pro + 联网搜索**：后端 400 防御 + 前端互斥锁定。
- **跨用户越权**：所有按 id 的查询都带 `user_id == current_user.id` 条件，统一 404。
- **密码与密钥**：bcrypt 哈希；API Key / JWT_SECRET 仅来自环境变量；`.env` 不入库；日志不打印 Key。
- **Markdown 安全**：不启用 raw HTML，链接 `rel="noopener noreferrer"`。
- **长输出与性能**：思考与正文都可能很长；前端用 rAF 批处理增量更新；Markdown 每次重渲染在作业规模下可接受。
- **SSE 断开**：后端取消上游并保存已生成部分（`finish_reason="cancelled"`）。
- **Windows 开发环境**：命令统一在 Git Bash 下执行；hooks 用 POSIX sh 编写以确保通过 Git Bash 生效。

## 15. 留给实施者的决定

- 具体依赖版本号在初始化时锁定为当时最新稳定版（不写死在设计里），只要求满足上述库选型。
- 颜色、字号、圆角等具体数值细节按 §10 的样式规范实现（参照 DeepSeek 官方网页风格：浅灰侧边栏、纯白主区域、浅蓝用户气泡、圆角输入卡片、蓝色 pill 开关与圆形发送按钮）。
- 文案细节（除本文明确规定的错误语义与提示外）可自行拟写。
- 组件内部拆分方式与纯函数命名，只要职责与上述一致。
- 预期测试用例的组织方式（文件命名、fixture 细节）。

**需用户 / 外部确认的前置项**：GitHub 仓库 URL、`DEEPSEEK_API_KEY`、GitHub 上 `main` 保护规则配置（见 §4）。这三项不阻塞文档产出，但阻塞首次提交与联调。
