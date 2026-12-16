# Supernova

Supernova 是一个 AI 辅助的互动游戏创作与游玩平台。创作者提交文字创意、文档、图片或视频，确认玩法规格后，由后台生成、构建并试玩验证游戏。通过验证的版本可私有预览，发布审核通过后可在发现页公开游玩。

![Supernova 发现页截图](./docs/images/discovery-page.png)

## 本地启动

需要 Docker 和 Docker Compose。宿主机开发与测试使用 Node.js 24+ 和 pnpm 11.25.0。

1. 首次启动时，在仓库根目录执行 `Copy-Item .env.example .env`，然后按下文填写 `.env`。已有配置可直接编辑原文件。
2. 执行 `docker compose config --quiet` 检查配置，再执行 `docker compose up --build --wait`。`migrate` 服务会在 Web 和 Worker 启动前执行数据库迁移。
3. 打开 MinIO 控制台，用 `MINIO_ROOT_USER` 和 `MINIO_ROOT_PASSWORD` 登录。首次使用时创建 `S3_BUCKET` 指定的私有桶，默认名为 `supernova-games`。上传和生成产物都使用该桶。
4. 打开 Web 注册账号，在 Mailpit 打开验证邮件。也可使用已配置的 Google 或 GitHub 登录。配置模型服务后，从「创作」提交创意并确认玩法规格。

| 服务 | 本地入口 |
| --- | --- |
| Web | [127.0.0.1:3000](http://127.0.0.1:3000) |
| 管理后台 | [127.0.0.1:3000/admin](http://127.0.0.1:3000/admin) |
| Mailpit 收件箱 | [127.0.0.1:8025](http://127.0.0.1:8025) |
| MinIO 控制台 | [127.0.0.1:9001](http://127.0.0.1:9001) |
| MinIO 对象 API | [127.0.0.1:9000](http://127.0.0.1:9000) |
| 游戏运行域 | [127.0.0.1:8080](http://127.0.0.1:8080) |

### 本地 Compose 启动必填环境变量

| 参数 | 用途 |
| --- | --- |
| `POSTGRES_DB` | Web、Worker 和迁移服务共用的 PostgreSQL 数据库名。 |
| `POSTGRES_USER`、`POSTGRES_PASSWORD` | PostgreSQL 账号与密码。 |
| `MINIO_ROOT_USER`、`MINIO_ROOT_PASSWORD` | 本地 MinIO 登录凭据。Compose 同时将它们传给 Web 和 Worker 作为 S3 访问凭据。 |
| `RUNTIME_TICKET_SECRET` | 签发运行域资源访问票据的随机密钥，至少 32 字节。可用 `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` 生成。 |

`APP_ORIGIN`、`RUNTIME_ORIGIN` 和 `S3_PUBLIC_ENDPOINT` 在本地默认使用上表的 Web、运行域和对象 API 地址。浏览器访问 Web 时使用与 `APP_ORIGIN` 一致的地址。将密钥保存在 Git 忽略的 `.env` 中。 [环境变量样例](./.env.example) · [Compose 配置](./compose.yaml)

### 开启功能所需配置

| 功能 | 参数与条件 |
| --- | --- |
| 玩法分析、生成和自动发布审核 | 填写 `OPENAI_API_KEY`，或同时填写 `OPENAI_RESPONSES_BASE_URL`、`OPENAI_RESPONSES_API_KEY`、`DASHSCOPE_API_KEY`、`ALIBABA_CLOUD_ACCESS_KEY_ID` 和 `ALIBABA_CLOUD_ACCESS_KEY_SECRET`。模型凭据全部留空时，Worker 的分析、生成和发布消费流程不会启动。 |
| 独立模型网关 | `OPENAI_RESPONSES_BASE_URL` 和 `OPENAI_RESPONSES_API_KEY` 成对填写。`OPENAI_TEXT_MODEL`、`OPENAI_VISION_MODEL` 按服务支持的模型设置，Compose 默认均为 `gpt-4.1-mini`。 |
| 生图、转写与审核服务 | 配置 `DASHSCOPE_API_KEY` 后使用阿里云百炼生图与转写，按账号需要填写 `DASHSCOPE_WORKSPACE_ID`。填写完整的阿里云 RAM AccessKey 后使用阿里云内容安全审核。OpenAI 路线的对应模型可用 `OPENAI_IMAGE_MODEL` 和 `OPENAI_TRANSCRIPTION_MODEL` 调整。 |
| 自定义玩法 | 设置 `CUSTOM_GENERATION_ENABLED=true`，并将创作者的 `users.id` 加入 `CUSTOM_GENERATION_ALLOWED_USER_IDS`。多个站内 UUID 用逗号分隔。 |
| 管理后台 | 将管理员密码的 Argon2id 哈希写入 `ADMIN_PASSWORD_HASH`，具体步骤见下文。 |
| OAuth | Google 使用 `GOOGLE_CLIENT_ID` 和 `GOOGLE_CLIENT_SECRET`，GitHub 使用 `GITHUB_CLIENT_ID` 和 `GITHUB_CLIENT_SECRET`。在提供方登记回调地址，分别为 `APP_ORIGIN` 加 `/auth/oauth/google/callback` 和 `/auth/oauth/github/callback`。 |
| 额度与计价 | `GENERATION_*_LIMIT`、`GAMEPLAY_ANALYSIS_*_LIMIT`、`CUSTOM_GENERATION_*_LIMIT` 配置任务并发、提交频率和模型调用等限额。`GAMEPLAY_ANALYSIS_TIMEOUT_MS` 设置分析时限，`GENERATION_PRICING_JSON` 设置计价参数。 |

修改 Web 或 Worker 配置后，运行 `docker compose up -d web worker` 应用配置。 [模型配置实现](./apps/worker/src/generation-pipeline.ts) · [成本测量](./memory-bank/cost-measurement.md)

## 真实部署必填环境变量

仓库的 Compose 文件用于本地开发。下表以对外提供创作、发布、游玩和管理后台的部署为目标，列出各服务需要接收的环境变量。

| 服务 | 参数 | 用途 |
| --- | --- | --- |
| Web、Worker、迁移服务 | `DATABASE_HOST`、`POSTGRES_DB`、`POSTGRES_USER`、`POSTGRES_PASSWORD` | 连接部署使用的 PostgreSQL。Web、Worker 和迁移服务使用同一数据库。 |
| Web | `APP_ORIGIN`、`RUNTIME_ORIGIN` | 分别配置主站和独立游戏运行域的 HTTPS 来源。主站来源用于同源请求校验、邮件链接和 OAuth 回调。生产环境部署使用 `NODE_ENV=production`，保持 Secure Cookie 启用。 |
| Web | `RUNTIME_TICKET_SECRET` | 签发运行域资源票据的随机密钥，至少 32 字节。 |
| Web、Worker | `S3_ENDPOINT`、`S3_BUCKET`、`S3_ACCESS_KEY_ID`、`S3_SECRET_ACCESS_KEY` | 连接 S3 兼容对象存储并访问私有桶。使用与桶所在区域匹配的 `S3_REGION`，代码默认 `us-east-1`。 |
| Web、运行域 | Web 的 `S3_PUBLIC_ENDPOINT`，Caddy 的 `RUNTIME_ASSET_ORIGIN` | Web 用浏览器可达的 HTTPS 对象 API 地址签发 URL。Caddy 的配置使用该地址的来源，为游戏运行域设置 CSP。 |
| Worker | `ATTACHMENT_PARSER_URL`、`CUSTOM_BUILD_URL`、`GAME_CHECK_URL` | 指向私网中的附件解析、隔离构建和试玩服务。开放自定义玩法时需要部署并接通隔离构建服务。 |
| Worker | 上文「玩法分析、生成和自动发布审核」中的一组完整模型凭据 | 启动玩法分析、生成与自动发布审核。 |
| Web | `ADMIN_PASSWORD_HASH` | 设置 Argon2id 哈希以启用 `/admin` 登录。 |
| Web | `SMTP_HOST`、`SMTP_PORT`、`SMTP_FROM` | 启用邮箱验证和密码重置。SMTP 服务要求认证时，同时配置 `SMTP_USER` 和 `SMTP_PASSWORD`。 |

启用 Google、GitHub 或自定义玩法试用时，还需填写上表之前列出的对应配置。对外部署时，保持数据库、Worker 和解析、构建、试玩服务处于私网。为对象存储配置签名上传和读取所需的 CORS，并在启动 Web 和 Worker 前执行数据库迁移。 [试用部署计划](./memory-bank/implementation-plan.md#九部署与交付) · [游戏运行域配置](./infra/runtime/Caddyfile)

## 系统架构与技术选型

| 模块 | 技术与职责 |
| --- | --- |
| `apps/web` | Next.js App Router、React、TypeScript 和 CSS Modules。页面、账号会话、站内 API、签名上传和治理入口由同一个 Web 服务提供。 |
| `apps/worker` | 独立 Node.js Worker。pg-boss 负责持久队列、并发和延迟重试，LangGraph.js 负责阶段编排、条件分支与返修。检查点保存在 PostgreSQL，后台任务可在创作者离开页面后继续。 |
| `packages/shared` | 用 Zod 定义玩法规格、API 输入、试玩步骤和游戏清单，供 Web、Worker 与试玩服务共用。 |
| `packages/game-runtime` | Phaser 3 提供 2D 渲染和输入，esbuild 将游戏编译为独立游戏包。运行协议 v1 对应受限规则生成，v2 对应隔离构建的自定义 TypeScript 游戏。 |
| 数据与对象 | PostgreSQL 17 和 Drizzle ORM 保存业务状态，事务协调记录写入和入队。MinIO 提供 S3 兼容对象存储，保存上传和版本产物。 |
| `infra/` | Compose 管理本地服务。Poppler 和 FFmpeg 负责隔离解析，Playwright 执行浏览器试玩，Caddy 提供独立游戏运行域。 |
| 测试与邮件 | Vitest 验证规则与契约，Playwright 验证浏览器行为。Nodemailer 发送账号邮件，Mailpit 接收本地测试邮件。 |

验收通过的版本按 `games/{gameId}/versions/{versionId}/` 存储 `manifest.json`、`bundle/` 和版本使用的 `assets/`。Web 按版本和权限签发短时资源地址，独立运行域通过沙箱 iframe 加载经过校验的游戏包。 [系统设计](./memory-bank/design-document.md) · [选型细节](./memory-bank/tech-stack.md)

## Agent 工作流

```mermaid
flowchart TD
    A["创作者提交文字与附件"] --> B["隔离解析与自动内容审核"]
    B -->|通过| C["素材理解 Agent"]
    B -->|需要人工| R["管理员审核"]
    R -->|通过| C
    B -->|拒绝| X["记录失败原因"]
    R -->|拒绝| X
    C --> D["策划 Agent 提取玩法规格"]
    D -->|需要澄清| U["创作者补充规则"]
    U --> B
    D -->|规则齐备| E["创作者确认，服务端冻结规格并入队"]
    E --> F["Worker 读取规格和生成路线"]
    F -->|受限规则 v1| G["生成 Agent 输出 Phaser 规则"]
    F -->|自定义 v2| H["测试 Agent 策划用例，平台校验并保存"]
    H --> I["代码 Agent 读取规格和用例，生成 TypeScript"]
    G --> J["按需生成并审核素材"]
    I --> J
    J --> K["隔离构建"]
    K --> L["Playwright 执行试玩和断言"]
    L -->|可修复且预算允许| Y["生成 Agent 根据失败证据修订候选"]
    Y --> J
    L -->|失败或超限| X
    L -->|通过| N["上传产物及证据，登记私有版本"]
    N --> P["创作者预览并提交发布"]
    P --> Q["后台核验版本并审核公开内容"]
    Q -->|通过| S["发现页公开游玩"]
    Q -->|需要人工| T["管理员处理发布申请"]
    Q -->|拒绝| X
    T -->|批准并通过版本复核| S
    T -->|拒绝| X
```

服务端根据确认规格和账号权限决定生成路线。自定义玩法在策划阶段保存用例，代码生成、实际试玩和候选返修沿用同一份用例。浏览器根据玩法验证通关或持续运行，并检查失败、重开和核心规则。 [生成工作流](./apps/worker/src/generation-workflow.ts) · [自定义用例策划](./apps/worker/src/custom-game-check-planning.ts)

## 管理后台与登录

管理员通过 `/admin` 使用独立密码登录，普通站内账号有自己的登录会话。在已运行的 Compose 环境中，可用 PowerShell 7.2+ 生成管理员密码哈希。

```powershell
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)
Read-Host "输入新管理员密码" -MaskInput |
  docker compose exec -T -w /app/apps/web web node -e 'const { hash } = require(''@node-rs/argon2''); const { readFileSync } = require(''node:fs''); const password = readFileSync(0, ''utf8'').replace(/\r?\n$/, ''''); if (!password) throw new Error(''Password is empty''); hash(password).then(console.log);'
```

1. 将完整输出写入 `.env`，格式为 `ADMIN_PASSWORD_HASH='$argon2id$…'`。外层单引号用于保留哈希中的 `$`。
2. 运行 `docker compose up -d web` 应用配置。
3. 打开管理后台，输入生成哈希时使用的原始密码。管理员会话有效期为 8 小时，也可主动退出。 [打开本地管理后台](http://127.0.0.1:3000/admin)

后台可处理草稿和生成输入的人工审核、发布审核、异常包、举报与受限作品，也可查看失败任务、处置记录和模型成本。草稿审核支持查看创意、关联附件和已记录的触发来源。可恢复的失败任务提供重试入口。 [后台实现](./apps/web/app/admin/page.tsx) · [管理员会话](./apps/web/src/auth/admin-session.ts)

## 已覆盖功能

- **账号与游玩** · 邮箱注册、验证和密码重置，Google / GitHub 登录及绑定。访客可发现、搜索、游玩和举报游戏，登录后可点赞与收藏。
- **多模态创作** · 同次提交文字创意和最多 5 个附件，支持 TXT、MD、PDF、PNG、JPEG、WebP 和 MP4。文档和图片每个最多 10 MiB，视频最多 30 MiB、30 秒。创作者可跟踪分析进度、回复澄清问题和确认规格。
- **生成与验收** · 支持受限规则生成和自定义单人 2D 游戏。可按需引用附件或生成素材，执行真实浏览器操作并保存验证结果和截图。联调样本包括像素横版、无尽贪吃蛇和塔防。
- **作品管理** · 私有预览、版本历史、再次编辑、重新生成、发布与下架。允许 Remix 的公开版本可派生草稿并保留来源署名。
- **恢复与治理** · 任务历史、Agent 阶段记录、失败重试、输入和发布审核、受控资源访问、任务与模型额度、用量和估算成本。 [开发与验收记录](./memory-bank/progress.md)

## 开发与排查

### 初始化三款公开样例

完成数据库迁移并创建 `S3_BUCKET` 对应的私有桶后，在仓库根目录执行以下命令。导入使用镜像内的公开版本快照，可在模型服务未配置的环境执行。

```sh
docker compose run --rm --no-deps worker node apps/worker/dist/seed-published-games.js
```

命令导入《荧光温室》《霜松冰窟：星核出口》《苔光守夜》的公开版本。样例保留作品和版本 ID、公开资料、manifest、bundle、关联素材与封面。导入会核对本地文件和对象存储的摘要，校验成功后登记版本。重复导入可验证和补齐样例对象，同时保留实例中已有的发布状态。遇到同 ID 的非样例作品时会报冲突。 [样例索引](./samples/published-games/index.json)

### 构建与测试

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm test
pnpm exec playwright install chromium
pnpm test:e2e
```

- 上传或游戏加载失败时，检查私有桶、`S3_PUBLIC_ENDPOINT`、运行域地址和浏览器中的签名资源请求。替换对象存储时，配置 CORS 允许 Web 来源发起 `PUT`，允许 Web 和游戏运行域发起 `GET`。
- 分析、生成或发布长时间未推进时，先运行 `docker compose ps`，再查看 `docker compose logs --tail 100 worker`。试玩和构建的服务日志分别由 `game-check` 和 `custom-build` 提供。
- `docker compose down` 停止服务。PostgreSQL 和 MinIO 的命名卷保存数据库和对象，`docker compose down -v` 会删除这些数据卷。

[贡献约定](./AGENTS.md) · [架构记录](./memory-bank/architecture.md) · [实施计划](./memory-bank/implementation-plan.md) · [MIT 许可证](./LICENSE)
