# 架构记录

## 当前仓库文件

| 文件 | 用途 |
| --- | --- |
| [README.md](../README.md) | 项目简介与文档入口。 |
| [AGENTS.md](../AGENTS.md) | 开发者和编码代理的协作指南，说明开工前应阅读的文档与里程碑记录要求。 |
| [LICENSE](../LICENSE) | 仓库许可证。 |
| [design-document.md](./design-document.md) | 产品范围、系统行为、数据与产物协议、安全边界和验收标准的依据。 |
| [tech-stack.md](./tech-stack.md) | 技术选型及取舍，包含 Web、Worker、Agent 编排、游戏打包和部署方案。 |
| [implementation-plan.md](./implementation-plan.md) | 按依赖排序的实施步骤及每一步的测试方法。 |
| [progress.md](./progress.md) | 记录已完成的工作、用户验收结果与下一项任务。 |
| [architecture.md](./architecture.md) | 汇总当前文件职责，以及实施中确认的组件边界和架构变化。 |

## 第 01 步确认的架构边界

- 计划使用 Next.js Web 处理页面和业务 API，由独立 Node.js Worker 执行长时间运行的生成任务。
- pg-boss 负责后台投递与重试，LangGraph.js 负责 Agent 阶段编排和检查点恢复。业务状态、队列和检查点以 PostgreSQL 为基础。
- 平台将通过校验的游戏规则打包为 Phaser 产物。运行时在独立域内隔离执行，从对象存储按作品版本加载 manifest、bundle 和素材。 [总体架构与产物协议](./design-document.md#系统设计)

## 第 02 步建立的 TypeScript 工作区

| 文件 | 用途 |
| --- | --- |
| [package.json](../package.json)、[pnpm-workspace.yaml](../pnpm-workspace.yaml)、[pnpm-lock.yaml](../pnpm-lock.yaml) | 声明 Node.js 版本要求、固定 pnpm 版本、发现工作区包、提供构建与测试入口并锁定依赖。 |
| [tsconfig.base.json](../tsconfig.base.json)、[.gitignore](../.gitignore) | 提供共享 TypeScript 编译选项，排除依赖、缓存、构建产物和测试报告。 |
| [Web package.json](../apps/web/package.json)、[Web tsconfig.json](../apps/web/tsconfig.json) | 声明 Next.js 的依赖和运行命令，配置 Web 包的 TypeScript 编译。 |
| [layout.tsx](../apps/web/app/layout.tsx)、[page.tsx](../apps/web/app/page.tsx) | 定义根布局、页面元数据和首页。首页通过共享 schema 校验 Web 服务标识。 |
| [Worker package.json](../apps/worker/package.json)、[Worker tsconfig.json](../apps/worker/tsconfig.json)、[Worker 入口](../apps/worker/src/index.ts) | 定义独立 Worker 的编译和启动方式。当前入口校验并输出服务标识，随后退出。 |
| [共享包 package.json](../packages/shared/package.json)、[共享包 tsconfig.json](../packages/shared/tsconfig.json)、[共享 schema](../packages/shared/src/index.ts) | 将服务标识 schema 及其推导类型编译为可供 Web 和 Worker 共用的 ESM 导出。 |
| [vitest.config.ts](../vitest.config.ts)、[schema 单测](../packages/shared/tests/service-identity.test.ts) | 发现共享包测试，验证 Web 与 Worker 标识可通过校验及未知服务会被拒绝。 |
| [playwright.config.ts](../playwright.config.ts)、[首页冒烟测试](../tests/e2e/home.spec.ts) | 启动已构建的 Web，检查首页响应、页面标题和可见标题。可通过环境变量选择本机 Chrome。 |

Web 和 Worker 都依赖共享包。根构建先生成共享包的 JavaScript 和类型声明，再构建两个应用。

## 第 03 步建立的本地服务

| 文件 | 用途 |
| --- | --- |
| [compose.yaml](../compose.yaml) | 拉起并检查六项本地服务。Web 与运行域使用不同端口，Worker 等待 PostgreSQL 就绪。PostgreSQL 和 MinIO 使用独立数据卷。 |
| [Dockerfile](../Dockerfile)、[.dockerignore](../.dockerignore) | 按锁文件在 Linux 容器中构建 Web 和 Worker，同一个非特权镜像由两个服务分别启动。构建上下文排除本地环境文件和缓存。 |
| [.env.example](../.env.example) | 提供本地 PostgreSQL 和 MinIO 的配置样例。Compose 在缺少必要配置时指出具体变量。 |
| [Caddyfile](../infra/runtime/Caddyfile) | 提供独立运行域的占位页面和健康接口。 |

Worker 以 PostgreSQL 查询结果决定健康状态，应用依赖通过 Compose 内部网络连接。Mailpit 监听本地 SMTP，浏览器可从同一台主机查看测试邮件。

## 第 04 步建立的账号数据边界

| 文件 | 用途 |
| --- | --- |
| [数据库连接](../apps/web/src/db/index.ts)、[账号表定义](../apps/web/src/db/schema.ts) | Web 通过 Drizzle 和 PostgreSQL 连接池访问用户与密码凭据表。 |
| [迁移配置](../apps/web/drizzle.config.ts)、[初始迁移](../apps/web/drizzle/0000_account-registration.sql)、[迁移执行入口](../apps/web/scripts/migrate.mjs) | 生成并执行版本化 SQL。Compose 在 PostgreSQL 接受 TCP 连接后运行一次迁移，成功后启动 Web。 |
| [注册表单](../apps/web/app/register/page.tsx)、[注册操作](../apps/web/app/register/actions.ts) | 从首页进入邮箱注册，服务端校验输入并在事务中创建用户与 Argon2id 凭据。数据库唯一约束防止并发创建重复账号。 |

规范化邮箱在用户表中可空且唯一，预留第三方账号无邮箱的场景。密码凭据独立存放。注册记录的邮箱验证时间初始为空。

## 第 05 步建立的会话边界

- [会话模块](../apps/web/src/auth/session.ts) 负责签发七天有效期的随机 Cookie、服务端鉴权与撤销。[数据库迁移](../apps/web/drizzle/0001_user-sessions.sql) 保存令牌摘要、用户关系、有效期及撤销时间。
- [登录操作](../apps/web/app/login/actions.ts) 验证 Argon2id 密码凭据并建立会话。[回跳处理](../apps/web/src/auth/return-path.ts) 将回跳限制在站内。
- [Create](../apps/web/app/create/page.tsx) 和[我的作品](../apps/web/app/my-games/page.tsx) 共用服务端鉴权。生产环境默认启用 Secure Cookie，[本地 Compose](../compose.yaml) 使用 HTTP 测试配置。

## 第 06 步建立的邮件验证边界

- [事务邮件模块](../apps/web/src/auth/mail.ts) 使用配置的应用来源生成链接，通过 SMTP 发送。Compose 的本地收件服务为 Mailpit。
- [邮箱验证模块](../apps/web/src/auth/email-verification.ts) 使用用户行锁串行化签发与消费。令牌仅存摘要，有效期 24 小时，每个账号至少间隔一分钟才能重发。[数据库迁移](../apps/web/drizzle/0002_email-verification.sql)
- 验证链接打开确认页，通过表单提交消费令牌。Create 使用数据库查得的邮箱验证状态决定展示验证入口或已验证状态。[验证页面](../apps/web/app/verify-email/page.tsx) · [Create](../apps/web/app/create/page.tsx)

## 第 07 步密码重置与会话撤销

- 邮箱验证与密码重置共用签发与消费规则，各自使用用途标记和有效期。账号行锁串行化同一账号的邮件令牌操作。[邮件令牌模块](../apps/web/src/auth/email-tokens.ts)
- 更新 Argon2id 哈希、消费重置令牌和撤销站内会话在同一事务执行。密码登录在签发会话前持有同一账号行锁，再确认已校验的密码哈希仍然有效。[密码重置模块](../apps/web/src/auth/password-reset.ts) · [会话模块](../apps/web/src/auth/session.ts)
- 密码重置申请和填写新密码分别在独立页面完成。[忘记密码](../apps/web/app/forgot-password/page.tsx) · [重置密码](../apps/web/app/reset-password/page.tsx)

## 第 08 步 Google OAuth

- Google 登录使用项目配置的回调来源和 openid-client 的 OIDC 校验。本地替身仅用于 HTTP 回环应用来源，且模拟提供方也必须是本地地址。[Google 配置](../apps/web/src/auth/google.ts) · [发起授权](../apps/web/app/auth/oauth/google/start/route.ts) · [回调](../apps/web/app/auth/oauth/google/callback/route.ts)
- 授权尝试保存 state 和浏览器绑定标识的摘要，回调按提供方、过期时间和消费状态原子更新。提供方与主体的组合标识用于关联用户。[授权尝试](../apps/web/src/auth/oauth-attempts.ts) · [账号关联](../apps/web/src/auth/oauth-identity.ts) · [OAuth 迁移](../apps/web/drizzle/0003_oauth-google.sql)

## 第 09 步 GitHub OAuth

- GitHub 使用 Arctic 的授权码流程，读取 GitHub 账号资料和邮箱列表，再将数字用户 ID 交给共用账号关联模块。本地测试来源必须是本地 HTTP 地址，正式部署使用 GitHub 固定端点。[GitHub 客户端](../apps/web/src/auth/github.ts) · [回调](../apps/web/app/auth/oauth/github/callback/route.ts)
- 会话查询读取是否绑定第三方身份。GitHub 无已验证邮箱的用户可以进入 Create，邮箱验证字段保留实际状态。[会话模块](../apps/web/src/auth/session.ts) · [Create](../apps/web/app/create/page.tsx)

## 第 10 步第三方账号绑定

- 两个提供方共享显式绑定规则。账号设置表单通过同源 POST 发起绑定，沿用各提供方的回调，并附带站内会话摘要。[账号设置](../apps/web/app/settings/account/page.tsx) · [绑定规则](../apps/web/src/auth/oauth-binding.ts) · [迁移](../apps/web/drizzle/0004_oauth-binding.sql)
- 完成绑定前校验浏览器与原始会话。写入事务锁定有效的会话记录，通过唯一约束保护提供方身份归属及同一个用户对同一提供方的绑定。[身份关联](../apps/web/src/auth/oauth-identity.ts)

## 第 11 步作品、版本与发布请求

- 作品表保存归属、可见性、当前公开版本、发布资料和修订号。版本表登记对象存储的 manifest 与资源索引。发布请求保存目标版本和资料快照。[表定义](../apps/web/src/db/schema.ts)
- 作品的公开版本和发布请求通过组合外键限定在同一作品。作品内版本号唯一，公开状态要求存在公开版本指针。[迁移](../apps/web/drizzle/0005_design-versions.sql)

## 第 12 步生成任务和执行尝试

- 生成任务保存作品、提交者、输入快照及幂等键。执行尝试保存序号、状态、阶段、租约和失败信息。同一任务最多保留一个活跃尝试。[表定义](../apps/web/src/db/schema.ts)
- 迁移为既有版本补录可追溯的任务及尝试，再添加必填和唯一的版本来源约束。固定规则样本使用独立的种子记录，供后续产物登记验证。[迁移](../apps/web/drizzle/0006_generation-tasks.sql) · [样本种子](../apps/web/scripts/seed-fixed-game.sql)

## 第 13 步游戏规则和 manifest 契约

- 共享包定义两类版本化规则及 manifest。分别校验协议版本、资源路径和摘要，再联合校验玩家、背景、道具、障碍或终点引用的必需图像。[共享规则](../packages/shared/src/game-contract.ts) · [契约测试](../packages/shared/tests/game-contract.test.ts)

## 第 14 步俯视角游戏运行时

- Phaser 场景读取经过校验的规则与独立素材地址，用 Arcade Physics 处理移动和碰撞，通过回调提供就绪、分数和赛果。[运行时](../packages/game-runtime/src/runtime.ts)
- esbuild 将运行时和固定的收集规则打包为单个浏览器模块。manifest 登记模块和 PNG 的大小与摘要。[打包入口](../packages/game-runtime/scripts/pack-sample.mjs) · [样本规则](../packages/game-runtime/samples/collection.json)

## 第 15 步平台跳跃运行时

- 平台跳跃场景使用 Phaser Arcade Physics。规则提供地面、平台、终点和坠落线。键盘事件处理起跳和重开，场景关闭时移除监听器。[平台跳跃场景](../packages/game-runtime/src/platform-scene.ts) · [样本规则](../packages/game-runtime/samples/platformer.json)
- 样本打包入口按模式生成不同版本。浏览器测试通过独立进程运行打包命令，再对生成的模块和素材运行操作验证。[打包入口](../packages/game-runtime/scripts/pack-sample.mjs) · [浏览器测试](../tests/e2e/collection-game.spec.ts)

## 第 16 步版本产物写入

- Worker 按作品与版本限定对象键，先写 bundle 和素材，最后写 manifest。条件写入避免覆盖，读回结果按大小与 SHA-256 核对。所有产物通过校验后登记数据库版本，重试复用已存在的相同版本。[对象存储与版本登记](../apps/worker/src/version-artifacts.ts)
- 本地 CLI 从配置读取 MinIO 端点、桶和凭据。桶由环境预先创建，CLI 接受产物目录、尝试 ID 和版本号。[登记入口](../apps/worker/src/register-version.ts)

## 第 17 步游戏资源授权

- 公开 Play 查询作品当前发布的版本，私有预览查询所有者指定的版本。API 返回 manifest 的签名地址和摘要，并签发有效期 90 秒的 HMAC 启动票据。票据绑定作品、版本以及预览者身份。[授权逻辑](../apps/web/src/games/artifact-access.ts)
- 资源兑换重新查询访问资格，只为已登记的 bundle 和素材路径签名，地址有效期受票据剩余时间限制。Web 通过外部可访问的存储地址签名，Worker 用内部端点登记产物。[资源兑换](../apps/web/app/api/runtime/resources/route.ts) · [环境示例](../.env.example)

## 第 18 步远端游戏加载

- 播放器在浏览器校验 manifest 的摘要、作品及版本标识，再申请对应版本的 bundle 和素材地址。Play 与预览通过同一播放器接入各自的授权入口。[播放器](../apps/web/src/games/player.tsx)
- Caddy 在独立来源服务沙箱运行器，并限制可加载的存储来源。模块使用浏览器 SRI 校验，宿主和运行器通过专用 MessageChannel 传递带 nonce 的就绪、分数、结局与错误消息。[运行器](../infra/runtime/public/runner.js) · [Caddy 配置](../infra/runtime/Caddyfile)

## 第 19 步播放器加载状态

- 浏览器初始化播放器后创建沙箱 iframe。每次重试或重开都会替换 iframe、取消旧请求并关闭旧消息通道。运行器检查必需素材，宿主区分版本不可用和授权过期。[播放器](../apps/web/src/games/player.tsx) · [运行器](../infra/runtime/public/runner.js)

## 第 20 步公开作品目录

- 首页和详情共用目录查询与作品卡片。查询要求作品公开且有当前发布版本，默认每页 12 条并按发布时间和作品 ID 排序。详情对不可见作品返回 404。[目录查询](../apps/web/src/games/catalog.ts) · [作品卡片](../apps/web/src/games/catalog-card.tsx) · [首页](../apps/web/app/page.tsx) · [详情](../apps/web/app/games/%5BgameId%5D/page.tsx)

## 第 21 步作品搜索

- 目录在 PostgreSQL 中对标题、作者和简介执行参数化的子串搜索。首页与详情共用搜索和分页的 URL 参数解析及链接生成。[目录查询](../apps/web/src/games/catalog.ts) · [首页](../apps/web/app/page.tsx)

## 第 22 步作品点赞

- 点赞表以作品和用户作为组合主键。首页和详情使用同一查询读取总数与当前用户状态。变更读取当前会话并在事务内检查作品可见性，重复新增按主键去重。[数据库迁移](../apps/web/drizzle/0007_game-likes.sql) · [点赞操作](../apps/web/src/games/like-action.ts) · [目录查询](../apps/web/src/games/catalog.ts)

## 第 23 步作品收藏

- 收藏以用户和作品为组合主键。私有列表只读取当前用户的收藏。新增时检查作品公开状态，取消时按当前用户和作品删除。已下架或受限作品显示不可用条目并保留取消入口。[数据库迁移](../apps/web/drizzle/0008_game-favorites.sql) · [收藏操作](../apps/web/src/games/favorite-action.ts) · [我的收藏](../apps/web/app/favorites/page.tsx)

## 第 24 步公开游玩计数

- 公开启动票据绑定游玩会话，浏览器在当前标签页保存会话以跨刷新去重。收到沙箱就绪消息后上报。Play API 校验票据与当前发布版本，按作品和会话的组合主键幂等登记。[播放器](../apps/web/src/games/player.tsx) · [资源授权与计数](../apps/web/src/games/artifact-access.ts) · [数据库迁移](../apps/web/drizzle/0009_game-plays.sql)

## 第 25 步私有上传

- 上传登记为当前用户创建私有对象键并签发有效期五分钟的 PUT 地址，绑定内容类型、大小及 SHA-256。完成确认通过内网读取对象，核验归属和实际字节，再将状态更新为 ready 或 rejected。后续解析负责完整解码及媒体时长核验。[上传服务](../apps/web/src/uploads/service.ts) · [格式与限额](../packages/shared/src/attachments.ts) · [迁移](../apps/web/drizzle/0010_private-uploads.sql)

## 第 26 步多模态输入

- Create 将当前消息及逐附件状态保存在输入组件。附件单独计算 SHA-256、直传存储并请求确认。失败重试复用已取得的上传登记，移除时取消该附件正在进行的请求。[Create 页面](../apps/web/app/create/page.tsx) · [输入组件](../apps/web/app/create/composer.tsx)

## 第 27 步隔离素材解析

- 解析服务只连接内部网络，容器限制 CPU、内存和进程数。服务用 Poppler 处理 PDF、FFmpeg 处理图像与视频，限制暂存体积、运行时间、PDF 页数、像素和视频时长。[解析服务](../infra/attachment-parser/server.mjs) · [容器](../infra/attachment-parser/Dockerfile) · [Compose](../compose.yaml)
- Worker 校验附件归属与对象摘要后传入受控解析端点，返回带附件 ID 的结果。有声视频可由调用方提供转写器处理 WAV。[Worker 接口](../apps/worker/src/attachment-parser.ts)

## 第 28 步任务提交与队列

- 任务提交持有账号行锁，依次检查幂等键、每日额度、并发和附件归属。pg-boss 使用 Drizzle 事务适配器，以首次尝试 ID 作为消息 ID，随业务数据一同提交。[任务事务](../apps/web/src/generation/submit.ts) · [请求处理](../apps/web/src/generation/request.ts)
- 迁移入口初始化 pg-boss 的独立 schema 和生成队列。Create 在网络失败时保留请求幂等键，按服务端响应展示提交结果及额度提示。[队列配置](../apps/web/src/generation/queue.ts) · [迁移入口](../apps/web/scripts/migrate.mjs) · [输入组件](../apps/web/app/create/composer.tsx)

## 第 29 步进度事件

- Worker 在尝试事务中核对租约代数并串行分配事件序号。事件只写固定阶段、类型和错误码，公开给创作者的文案由共享字典生成。[事件写入](../apps/worker/src/generation-events.ts) · [迁移](../apps/web/drizzle/0011_agent-events.sql) · [共享字典](../packages/shared/src/generation-progress.ts)
- 进度查询核对任务和作品归属，最新尝试与事件在同一读快照中取得。客户端用尝试 ID 和序号分页，尝试变化时替换日志。[进度查询](../apps/web/src/generation/progress.ts) · [Create 进度面板](../apps/web/app/create/task-progress.tsx)

## 第 30 步任务历史

- 历史查询在单一读快照中按归属、作品和任务状态读取列表及详情。详情展示经校验的输入、尝试和关联版本，网址保存筛选与选中任务。[历史查询](../apps/web/src/generation/history.ts) · [我的作品](../apps/web/app/my-games/page.tsx)

## 第 31 步工作流与执行权

- LangGraph 阶段图由运行方注入阶段实现，检查点按尝试 ID 存放于独立 PostgreSQL schema。会话锁串行化同一线程的图执行，租约代数和到期时间共同保护进度、续租与终态更新。[工作流](../apps/worker/src/generation-workflow.ts) · [队列消费入口](../apps/worker/src/generation-consumer.ts) · [租约](../apps/worker/src/generation-lease.ts)

## 第 32 步输入审核

- 输入审核调用 OpenAI Moderation，命中标记时拒绝，未标记但达到可配置分数阈值时转人工。审核表只保存决定和固定原因。[审核服务](../apps/worker/src/input-review.ts) · [迁移](../apps/web/drizzle/0012_input-reviews.sql)
- 待审尝试以 LangGraph 中断保存断点并释放业务租约。人工决定落库后重新投递可恢复同一尝试。治理页面在第 49 步接入。[队列消费入口](../apps/worker/src/generation-consumer.ts)

## 第 33 步素材理解

- Worker 依据原始快照和附件归属读取已审核输入，将创意、提取内容、图像和转写标记为不可信数据。素材理解模型只接收当前任务的资料，输出校验覆盖全部附件 ID，并拒绝工具调用。[素材理解与转写](../apps/worker/src/asset-understanding.ts)
- 阶段结果以尝试 ID 和阶段唯一登记，写入受租约保护。保存经校验的结构化摘要供下游复用。[阶段结果](../apps/worker/src/stage-results.ts) · [迁移](../apps/web/drizzle/0013_generation-stage-results.sql)

## 第 34 步游戏策划

- 策划 Agent 将素材摘要转为首版游戏规格，明确输入方式、胜负条件和可选时间限制。规格经校验后保存，超出范围的结果记录固定失败码并结束尝试。[策划阶段](../apps/worker/src/game-planning.ts) · [队列消费入口](../apps/worker/src/generation-consumer.ts)

## 第 35 步规则生成

- 生成节点校验受限规则及角色、道具和背景图片需求。格式或规则校验失败时，最多两次使用固定反馈请求纠正。通过校验的结果按尝试保存供后续生图和构建使用。[规则生成](../apps/worker/src/game-generation.ts)

## 第 36 步生图与打包

- 生图节点生成并审核 PNG，私有缓存键由尝试 ID 和图片需求摘要组成。构建读取批准清单后核对素材摘要。[生图阶段](../apps/worker/src/game-images.ts) · [构建入口](../apps/worker/src/game-build.ts)
- 样本和生成版本共用打包器，使用固定 Phaser 入口并把图片登记为独立资源。[通用打包器](../packages/game-runtime/scripts/pack-game.mjs)

## 第 37 步沙箱验证

- 检查服务在内部网络的限额容器中构建候选游戏。Playwright 用受控资源加载 Phaser，核对收集分数、生存计时和平台跳跃终点。[检查服务](../infra/game-check/server.mjs) · [容器配置](../compose.yaml)
- 失败证据映射到固定修复建议。LangGraph 最多返回生成节点两次，每轮规则、审核素材和检查结果按修订保存，只有验证通过的修订进入登记。[测试阶段](../apps/worker/src/game-test.ts) · [工作流](../apps/worker/src/generation-workflow.ts)

## 第 38 步版本登记与运行入口

- 通过试玩的修订使用尝试 ID 作为版本标识。产物逐个写入并读回验证后，事务在租约保护下分配作品版本号并同时登记版本、成功事件和任务终态。[版本登记](../apps/worker/src/finalize-game.ts) · [对象写入](../apps/worker/src/version-artifacts.ts)
- 配置 OpenAI 密钥后，常驻 Worker 启动 pg-boss 消费并连接完整的生成节点。[Worker 入口](../apps/worker/src/index.ts) · [生成配置](../apps/worker/src/generation-pipeline.ts)

## 第 39 步故障恢复

- 同一次尝试的自动重试沿用检查点、八分钟执行时限和数据库模型调用计数。用户重试在事务内检查归属、错误码与活动尝试，并原子创建尝试和队列消息，沿用任务原始快照。[Worker 恢复](../apps/worker/src/generation-consumer.ts) · [模型限额](../apps/worker/src/model-budget.ts) · [重试事务](../apps/web/src/generation/submit.ts)

## 第 40 步模型用量和成本

- 请求发送前以唯一调用 ID 写入待核对记录，收到响应后保存供应商请求 ID、可用用量和估算金额。配置项 `GENERATION_PRICING_JSON` 提供版本号及按模型配置的每单位纳美元单价。缺量或缺价时保留待核对状态。[计量入口](../apps/worker/src/model-budget.ts) · [迁移](../apps/web/drizzle/0015_agent-usage.sql)
- 私有任务详情按任务归属读取用量汇总。治理查询按时间、模型和任务聚合，管理页面在后续治理步骤接入。[汇总查询](../apps/web/src/generation/cost.ts)

## 第 41 步作品列表与版本历史

- 所有者可按公开状态浏览作品，在版本历史查看公开指针、审核状态和来源任务。预览页面与资源接口分别校验版本所有权。[作品查询](../apps/web/src/games/owned-games.ts) · [我的作品](../apps/web/app/my-games/page.tsx) · [预览页面](../apps/web/app/preview/%5BgameId%5D/%5BversionId%5D/page.tsx)

## 第 42 步版本编辑与重新生成

- 编辑草稿按来源版本保存，原输入从版本所关联任务的快照取得。保存草稿和生成时校验所有者、作品限制及附件归属。[版本输入](../apps/web/src/generation/version-input.ts) · [Create 编辑界面](../apps/web/app/create/composer.tsx) · [迁移](../apps/web/drizzle/0016_generation-drafts.sql)

## 第 43 步发布资料

- 发布表单以版本的策划结果和已登记图片作为默认值。提交时锁定作品、递增发布修订并保存资料快照。所有者可读取最新版申请及审核原因。[发布资料服务](../apps/web/src/games/publication.ts)

## 第 44 步发布审核与公开版本

- 发布 Worker 校验 manifest 与各资源的摘要，审核公开文字和图片。提交决定时锁定作品和申请并核对发布修订号。[发布审核](../apps/worker/src/publication-consumer.ts)
- 已批准的封面使用当前公开版本的资源索引签发访问地址。[资源授权](../apps/web/src/games/artifact-access.ts)

## 第 45 步公开资料与下架

- 修改入口只能提交当前公开版本的资料。下架事务更新可见性和发布修订号，并将尚未生效的审核申请标记为已被替代。[发布与下架服务](../apps/web/src/games/publication.ts)

## 第 46 步 Remix

- 派生时锁定当前公开来源，确认版本仍获授权。草稿保存公开资料快照、来源版本与署名，最多把三张已发布图片登记为派生者持有的素材引用。生成、试玩和发布沿用派生作品自身的流程。[派生服务](../apps/web/src/games/remix.ts) · [迁移](../apps/web/drizzle/0017_remix-seed.sql)

## 第 47 步治理会话

- 管理员密码用配置的 Argon2id 哈希验证。会话令牌仅在 `/admin` 路径使用，数据库保留摘要、八小时有效期和撤销时间。数据库限制全站每分钟最多十次密码校验。[管理员会话](../apps/web/src/auth/admin-session.ts) · [迁移](../apps/web/drizzle/0018_admin-sessions.sql)
## 第 48 步举报受理

- 作品详情和 Play 共用举报表单，并绑定页面所见版本。提交时核对公开指针。事务按提交者串行校验限额，按提交者、版本和原因去重。访客在两个入口共用同一站内标识。[举报表单](../apps/web/src/games/game-report.tsx) · [举报服务](../apps/web/src/games/reports.ts)

## 第 49 步治理处置

- 后台的处置请求在服务端再次验证管理员会话，审核决策与队列消息同事务写入。限制或解除限制推进发布修订号，解除限制后作品处于已下架状态。[治理服务](../apps/web/src/games/governance.ts) · [迁移](../apps/web/drizzle/0020_moderation-actions.sql)

## 第 50 步业务事件和指标

- 业务事件视图关联生成尝试、发布申请、游玩与举报记录。启动票据绑定本次启动，失败时仅记录阶段和固定错误码。[事件视图](../apps/web/drizzle/0021_business-events.sql) · [指标查询](../apps/web/src/games/metrics.ts)

## 第 51 步移动端 Play

- 公开 Play 通过 CSS 媒体查询判断视口和主要指针，移动设备显示键盘游玩提示。桌面设备继续使用原运行器和授权流程。[公开播放器](../apps/web/src/games/public-player.tsx)

## 第 52 步生成成本测量

- Worker 可通过 `OPENAI_RESPONSES_BASE_URL` 和 `OPENAI_RESPONSES_API_KEY` 为素材理解、策划、生成和测试诊断配置独立的 Responses 网关。配置 `DASHSCOPE_API_KEY` 后，Worker 使用百炼的万相生图和千问转写。配置阿里云 RAM AccessKey 后，创意和附件、生成素材及发布审核使用阿里云内容安全。[Worker 配置](../apps/worker/src/generation-pipeline.ts) · [Compose](../compose.yaml)
- 内容安全使用 `comment_detection_pro` 审核文本，使用 `baselineCheck` 审核图片。图片经服务签发的临时 OSS 凭据上传，返回的风险分级由 Worker 映射到现有审核决定。[内容安全适配器](../apps/worker/src/green-moderation.ts)
- 成本脚本用公开费率给成功但金额为空的内容安全调用估价，保留账本原值。报告把同一任务的所有尝试纳入费用，并按币种推算月支出。[测算脚本](../apps/worker/scripts/measure-generation-cost.mjs)
- 百炼适配器提交 WAV 和生图提示，下载 PNG 后交给现有审核与对象存储流程。百炼按张或秒以 CNY 写入同一用量账本，报告按币种汇总。账本金额使用十亿分之一货币单位，历史 USD 记录使用相同的精度。[百炼适配器](../apps/worker/src/dashscope-media.ts) · [测算脚本](../apps/worker/scripts/measure-generation-cost.mjs)
- 策划 Agent 请求同一层级的结构化字段，并在 Worker 中按玩法还原原有策划结构。策划校验、检查点与后续生成继续使用原有结构。[策划 Agent](../apps/worker/src/game-planning.ts)
- Web 在提交事务内执行账号每日限额和在途限额。Worker 在发出模型请求前为当前尝试预留一次调用额度，超限时任务以 `quota_exceeded` 结束。三个阈值均可通过 Compose 环境覆盖。[提交限额](../apps/web/src/generation/submit.ts) · [模型限额](../apps/worker/src/model-budget.ts)
- Worker 的测算命令按任务 ID 读取计费账本，将同一任务的所有尝试计入费用。输出各计费类别、待核对调用及已知成本推算。[测算脚本](../apps/worker/scripts/measure-generation-cost.mjs) · [测算步骤](./cost-measurement.md)
- Worker 的默认生图模型为 `gpt-image-2.6-flare`。Compose 将文字、视觉、生图和转写的模型配置传给 Worker。[Compose 配置](../compose.yaml)
- 计费账本支持分别按文本 token、音频 token 或供应商返回的音频时长核算转写调用。[模型计费](../apps/worker/src/model-budget.ts)

## 自定义玩法 · 计划

- [Create 表单](../apps/web/app/create/composer.tsx) 与任务提交服务将保存生成方式及多模态输入快照。作品与任务的旧记录按 v1 读取。
- [Worker 工作流](../apps/worker/src/generation-workflow.ts) 将增加自定义代码生成、隔离构建和玩法验收节点，沿用素材处理、任务租约、检查点、修复及脱敏事件。
- [产物契约](../packages/shared/src/game-contract.ts) 与 [播放器](../apps/web/src/games/player.tsx) 将支持 v2 自定义入口。版本目录继续保存公开分发所需的 manifest、bundle 和素材。源码与测试证据通过私有引用保存，发布检查绑定到版本。
- [实施计划第 53–68 步](./implementation-plan.md#七自定义玩法) 定义迁移、隔离、成本与端到端验收。开发和验收完成后在本文件记录实际落地的文件及职责。

## 第 53 步生成方式与协议

- 共享输入 schema 为历史草稿和任务补上预设玩法默认值，任务快照校验方式与协议组合，Worker 在执行前读取快照协议。[生成输入](../packages/shared/src/generation-input.ts) · [队列消费者](../apps/worker/src/generation-consumer.ts)
- Web 在提交和重试入口检查自定义开关与测试账号名单，提交时由服务端根据方式写入协议。[试用访问规则](../apps/web/src/generation/custom-access.ts) · [任务提交](../apps/web/src/generation/submit.ts)
- 迁移为作品版本保存生成方式并约束协议组合。历史版本查询返回协议和方式，播放器比对授权协议与 manifest 协议。[版本迁移](../apps/web/drizzle/0022_generation-mode.sql) · [作品历史](../apps/web/src/games/owned-games.ts) · [播放授权](../apps/web/src/games/artifact-access.ts) · [播放器](../apps/web/src/games/player.tsx)

## 第 54 步 Create 多模态输入

- [Create 页面](../apps/web/app/create/page.tsx) 按当前账号下发入口可见性，[聊天输入](../apps/web/app/create/composer.tsx) 将生成方式与创意和附件引用一起提交。模式切换计入提交去重，附件继续通过私有上传确认。
- [输入恢复](../apps/web/src/generation/version-input.ts) 为任务和草稿恢复模式及附件名称，[历史查询](../apps/web/src/generation/history.ts) 校验冻结快照，[我的作品](../apps/web/app/my-games/page.tsx) 展示任务的生成方式。

## 第 55 步自定义玩法策划

- [玩法规格](../packages/shared/src/custom-game-plan.ts) 校验操作、状态转换、胜负条件、素材引用和验收关联。[自定义策划节点](../apps/worker/src/custom-game-planning.ts) 使用素材理解结果生成规格，在当前尝试的检查点内保存。
- [Worker 分发](../apps/worker/src/generation-pipeline.ts) 根据持久化输入协议选择策划节点。[任务进度服务](../apps/web/src/generation/progress.ts) 从规格提取摘要，由 [Create 进度面板](../apps/web/app/create/task-progress.tsx) 展示。

## 第 56 步自定义游戏运行契约

- [manifest 契约](../packages/shared/src/game-contract.ts) 校验 manifest 和运行协议的版本对应关系。[自定义宿主接口](../packages/game-runtime/src/custom-runtime.ts) 提供受控素材解析和状态回调。
- [播放器](../apps/web/src/games/player.tsx) 将验证过的协议、摘要和资源通过消息通道交给运行帧。[运行帧加载器](../infra/runtime/public/runner.js) 按协议选择入口注册。重开重新申请并加载已登记的产物。

## 第 57 步隔离构建

- [自定义编译脚本](../packages/game-runtime/scripts/build-custom.mjs) 校验源码并用固定依赖构建单一 bundle。[构建服务](../infra/custom-build/server.mjs) 限制请求体积、并发与编译时间，[子进程入口](../infra/custom-build/compile.mjs) 负责传递源码与产物。
- [构建镜像](../infra/custom-build/Dockerfile) 预装 SDK 和引擎，[Compose](../compose.yaml) 设置内部网络及 CPU、内存、进程与临时目录配额。

## 第 58 步试玩隔离

- [运行环境配置](../infra/runtime/Caddyfile) 设置内容与权限策略。[运行帧加载器](../infra/runtime/public/runner.js) 验证 v2 字节和摘要，并切换到只允许本地 Blob 的资源策略。[播放器](../apps/web/src/games/player.tsx) 传递已登记资源的完整性信息。
- [测试服务](../infra/game-check/server.mjs) 对独立试玩进程组设置外部超时，[自定义浏览器进程](../infra/game-check/custom-browser.mjs) 加载沙箱运行帧并限制请求路由。

## 第 59 步自定义代码与素材

- [源码生成](../apps/worker/src/custom-game-generation.ts) 校验受控文件集和素材引用，将源码按摘要写入私有对象存储。[素材阶段](../apps/worker/src/game-images.ts) 验证图片并审核，自定义附件帧从已审核的输入快照及上传归属解析。
- [生成节点分发](../apps/worker/src/generation-pipeline.ts) 选择 v2 源码生成器，继续使用编排器控制调用额度、素材处理与状态记录。

## 第 60 步玩法验收

- [测试描述](../packages/shared/src/custom-game-checks.ts) 限制输入动作、次数及可观察条件。[测试节点](../apps/worker/src/custom-game-test.ts) 将规格与源码交给测试 Agent 并检查规则覆盖，浏览器读取已审核资源。
- [试玩执行器](../infra/game-check/custom-browser.mjs) 以真实键盘输入执行受控步骤，检查游戏容器里可见的文字与运行结果。每个测试用例及重开从新的运行帧开始。

## 第 61 步修复与恢复

- [构建节点](../apps/worker/src/custom-game-build.ts) 在指定修订下记录编译诊断或私有 bundle 摘要。[测试节点](../apps/worker/src/custom-game-test.ts) 复用已记录结果并输出有界修复反馈。[编排](../apps/worker/src/generation-workflow.ts) 从已保存的检查点恢复，并在修复时进入下一修订。

## 第 62 步登记自定义版本

- [产物打包](../apps/worker/src/game-build.ts) 只将通过验收且摘要相符的 v2 bundle 与获准素材打包。[版本登记](../apps/worker/src/finalize-game.ts) 复用对象校验与租约，事务登记模式、协议、修订和摘要。[验收字段迁移](../apps/web/drizzle/0023_custom-version-verification.sql) 为版本保存证据引用。

## 第 63 步任务历史与脱敏日志

- [消费者](../apps/worker/src/generation-consumer.ts) 记录修复事件，[事件标签](../packages/shared/src/generation-progress.ts) 定义可展示的固定诊断。[历史查询](../apps/web/src/generation/history.ts) 按所有者读取任务和每次尝试的近期事件，由 [我的作品](../apps/web/app/my-games/page.tsx) 展示。

## 第 64 步版本编辑

- [输入恢复](../apps/web/src/generation/version-input.ts) 比对原始快照与版本协议，加载对应草稿。[版本生成路由](../apps/web/app/api/games/%5BgameId%5D/versions/%5BversionId%5D/generation/route.ts) 从冻结输入重投任务。[作品历史](../apps/web/app/my-games/page.tsx) 展示版本生成方式和当前公开状态。

## 第 65 步自定义版本审核

- [试玩执行器](../infra/game-check/custom-browser.mjs) 截取通过断言的通关画面，[测试节点](../apps/worker/src/custom-game-test.ts) 在私有区保存其摘要和对象。[发布消费者](../apps/worker/src/publication-consumer.ts) 在自动和人工批准前验证版本证据及资源完整性，并在自动路径审核截图。

## 第 66 步自定义玩法 Remix

- [Remix 服务](../apps/web/src/games/remix.ts) 在事务中校验当前公开版本和派生授权，将来源规则的可复用描述与模式写进草稿。同一事务登记已获授权的图片引用，并保留源版本署名。

## Bento Web 界面 · 共享基础与发现

- 已发布的《荧光温室》《霜松冰窟：星核出口》《苔光守夜》可从仓库样例初始化。导入命令沿用版本上传与读回校验，事务登记公开元信息和版本指针，用仅供样例的作者与任务行满足数据库关联。已在新 PostgreSQL 和 MinIO 实例验证重复导入、首页展示和三款游戏的公开 Play。[样例索引](../samples/published-games/index.json) · [导入入口](../apps/worker/src/seed-published-games.ts)

- 发现页将搜索栏与游戏列表放在独立的布局行。列表区域隐藏滚动条，支持滚轮、触摸和键盘滚动。视口较矮时恢复整页滚动，搜索栏在目录内吸顶。[发现页](../apps/web/app/page.tsx) · [目录样式](../apps/web/src/games/catalog.module.css)

- Web 应用使用统一主题变量和响应式导航。发现、公共详情与收藏共用作品封面及互动控件。目录首屏按发布时间布置 Bento 网格，并沿用 URL 搜索和分页。缺少作品封面时显示本地像素风封面示意。[主题](../apps/web/app/globals.css) · [导航](../apps/web/src/ui/site-header.tsx) · [作品卡片](../apps/web/src/games/catalog-card.tsx)

## Bento Web 界面 · 账号

- 登录、注册及邮件流程共用账号布局。账号设置呈现当前会话的邮箱验证和第三方绑定状态，表单沿用原有操作及回跳规则。[账号布局](../apps/web/src/ui/auth-layout.tsx) · [账号设置](../apps/web/app/settings/account/page.tsx)

## Bento Web 界面 · 游玩

- 公开游玩与私有预览共用播放器分栏，显示加载、失败、结束和重开状态。公开游玩在移动设备展示封面与键盘提示，举报弹窗沿用当前公开版本的服务端表单。[播放器](../apps/web/src/games/player.tsx) · [设备提示](../apps/web/src/games/public-player.tsx) · [举报弹窗](../apps/web/src/games/report-dialog.tsx)

## Bento Web 界面 · 创作和发布

- 创作区在双列展示附带素材的输入和任务进度，任务日志保留重试和版本入口。「我的作品」提供作品及生成任务视图，保留作品、版本和任务之间的链接。发布表单由版本所有者预览已登记封面，并在表单校验失败后保留编辑内容。[创作](../apps/web/app/create/page.tsx) · [我的作品](../apps/web/app/my-games/page.tsx) · [封面授权](../apps/web/src/games/artifact-access.ts)

## Bento Web 界面 · 治理

- 管理员独立登录沿用原会话。治理页以指标卡片、队列切换及举报双栏组织既有操作，保留其他审核、成本及事件追踪入口。[治理](../apps/web/app/admin/page.tsx)

## Bento Web 界面 · 作品封面与任务恢复

- 作品卡片和生成结果展示登记封面及版本信息。私有封面接口校验当前用户及版本归属，缺少素材时使用本地示意图。直接打开任务可恢复已保存的创意与附件，提交后继续显示当前输入。[封面接口](../apps/web/app/api/games/%5BgameId%5D/versions/%5BversionId%5D/cover/route.ts) · [任务快照](../apps/web/src/generation/version-input.ts)
- 使用独立 PostgreSQL 和 MinIO 验证 15 条页面路由、移动端 Play 提示、生成失败重试和发布流程。Play 测试覆盖实际清单、游戏包和素材请求，以及阻断游戏包后的恢复。发布测试使用确定性的审核结果，验证 Worker 检查对象内容并切换公开版本。

## 第 67 步自定义限额与用量

- [提交和重试](../apps/web/src/generation/submit.ts) 在账号事务锁下统计通用及自定义任务额度。日限额按 UTC 计算，重试沿用原任务并占用在途额度。
- [生成消费者](../apps/worker/src/generation-consumer.ts) 将输入协议传给 [调用账本](../apps/worker/src/model-budget.ts)。账本在同一事务中验证租约、扣取尝试额度并登记调用。
- [成本查询](../apps/web/src/generation/cost.ts) 为 [治理页](../apps/web/app/admin/page.tsx) 提供按模式、任务和尝试阶段的聚合。[成本脚本](../apps/worker/scripts/measure-generation-cost.mjs) 按币种计算实际样本费用及每次成功估价，并从阶段事件计算构建和试玩时长。可在 [Compose](../compose.yaml) 和 [环境变量示例](../.env.example) 中查阅配置入口。

## 第 68 步联调修正

- [自定义编译](../packages/game-runtime/scripts/build-custom.mjs) 接受宿主类型定义中的无运行时属性签名。[源码 Agent](../apps/worker/src/custom-game-generation.ts) 明确平台宿主类型和可断言的界面文本要求。
- [策划节点](../apps/worker/src/custom-game-planning.ts) 要求每项验收可以从初始状态用普通按键到达。[测试节点](../apps/worker/src/custom-game-test.ts) 针对 Sol 使用低推理强度生成浏览器检查。

- [试玩服务](../infra/game-check/server.mjs) 为整组自定义用例提供 30 秒外层时限。[源码 Agent](../apps/worker/src/custom-game-generation.ts) 指定 Phaser Canvas 和固定的逻辑尺寸，避免无头 Chromium 中 WebGL framebuffer 启动故障。

- [发布表单服务](../apps/web/src/games/publication.ts) 用自定义策划规格预填公开资料和按键说明。[构建服务](../infra/custom-build/server.mjs) 将 esbuild 的 Go 调度并发固定为 2，适配容器 CPU 与进程限额。

- [Compose](../compose.yaml) 为两个隔离服务启用 init 以回收子进程。[玩法验收节点](../apps/worker/src/custom-game-test.ts) 在缺少规则覆盖、声明外按键或胜负重开断言时让测试 Agent 修正一次用例，再决定是否返修候选。

- 本地验收覆盖真实多模态生成、v2 发布及双钥匙派生。发布后通过 [产物授权](../apps/web/src/games/artifact-access.ts) 读取当前版本的独立资源。关闭 [自定义入口](../apps/web/src/generation/custom-access.ts) 只限制创建与重试，公开 Play 继续按作品版本授权。开关、日额度及实测费用见 [成本测量](./cost-measurement.md)。

## 像素风横版样板 · 最后的信标

- 新打包的预设横版游戏使用独立的世界尺寸和画布视口。Phaser 按容器等比缩放，镜头在世界边界内跟随角色，背景以较慢速度横移。运行帧清除默认页边距。已登记版本按各自的不可变游戏包加载。[运行时](../packages/game-runtime/src/runtime.ts) · [横版场景](../packages/game-runtime/src/platform-scene.ts) · [运行帧](../infra/runtime/public/runner.html)
- 《最后的信标》样板提供两个缺口、像素角色动作、守卫、星核和信标门控。样板通过预设打包和私有版本登记链路试玩。生成器继续按原有策划范围产出预设玩法。[样板规则](../packages/game-runtime/samples/beacon.json) · [浏览器验收](../tests/e2e/collection-game.spec.ts)

## 像素风横版创作

- 预设玩法策划为新横版任务保存主题配色、缺口数和守卫生命。Worker 按这些参数布局可达地形，生成并审核主题远景。Phaser 复用跟随镜头、地块和透明像素角色动作。带守卫的关卡记录取核和终点条件。[策划](../apps/worker/src/game-planning.ts) · [布局](../apps/worker/src/game-generation.ts) · [横版场景](../packages/game-runtime/src/platform-scene.ts)
- 隔离浏览器用真实按键检查新横版关卡的起跳、镜头、视差和画布尺寸，并验证战斗、取核、通关及重开。历史记录没有横版像素参数时按旧流程读取。[试玩验收](../infra/game-check/server.mjs) · [试玩节点](../apps/worker/src/game-test.ts)


## 第 69–75 步 · 计划中的创作流程

- Create 的多模态草稿先进入可恢复的私有分析。分析复用现有审核、隔离解析和素材理解，服务端按核心机制和能力表匹配路线。确认时冻结规格摘要并原子入队。现有历史、额度和账本关联分析记录。
- 两条生成路径计划共享规格及规则 ID。验收证据按结束方式采集，同一版本的候选、资源、规格和截图可相互追溯。旧作品继续由各自 manifest 协议加载。具体接口、存储及测试随实现补记。[设计与契约](./design-document.md#9-玩法理解分流与验收) · [实施步骤](./implementation-plan.md#八玩法理解分流与无尽验收)
- 第 69 步新增共享 `gameplaySpecSchema` v1，规则和结束条件各有唯一 ID、来源和验收预期。来源校验以当前草稿的附件 ID 和媒体类型为准。预设能力表 v1 检查机制组合、参数、输入绑定及结束条件，并在存在待澄清规则时返回问题状态。Create 在第 70 步接入该契约。
- 第 70 步通过 `/api/gameplay-analyses` 和独立 pg-boss 队列执行草稿审核、隔离解析、素材理解及规格提取。Create 用当前标签页的分析 ID 恢复私有草稿。治理审核可以继续原分析。生成事务核对输入及附件用途和摘要、规格摘要、能力表版本及当前权限，再冻结规格、关联分析和任务、登记审核结果并入队。同一分析只创建一个任务。分析调用从开始起就关联私有分析记录写入用量账本。
- 第 71 步由 Worker 核对任务快照摘要，再将确认规格映射为预设配置或自定义策划。阶段结果保存规格摘要，候选、构建和验证重放时核对该值。版本验证记录同一摘要，历史任务沿用原协议及策划流程。自定义测试根据确认的规则 ID 检查覆盖并回传缺项，原任务重试复用冻结输入与审核。
- 第 72 步为有终点与无尽规格选择证据时机。平台横版在通关截图后验证重开及坠落。基于格子的无尽蛇由隔离 Playwright 模拟按键和时钟，读取游戏画布的像素以核对移动、增长和补果，核对碰撞时停止及重开。画布的采样位置和颜色是候选接口的一部分，分数和比赛信号用于交叉校验。新增规格版本登记时要求截图摘要。
- 第 73 步在登记时读回审核截图。发布从任务快照和验收结果核对规格摘要、规则、截图和 bundle，并按版本验证资源。已登记的旧协议按原证据读取。任务历史提供确认时的规格及可公开给任务所有者的失败规则编号。Remix 派生使用公开作品资料和素材，保留来源署名。
- 第 74 步在账号锁内限制每小时和在途的草稿分析，在 Worker 内限制调用数和执行时间。账本事件通过分析或尝试关联任务，成本查询按阶段、路线、价格版本及币种汇总。分析成功提交后以同一记录关联任务。
- 第 75 步联调补充分析阶段检查点。重试复用已通过的输入审核和结构化素材摘要。无尽蛇验收在隔离浏览器中固定果实相关随机序列，用受限的有目标寻路来操作角色，继续按画面观测判断游戏规则。
- Compose 中预设横版和四模态无尽版本均通过审核与发布。访客可重试失败的资源加载并从 MinIO 获得同一版本的三类资源。原输入重试保留冻结规格及审核并使用独立尝试。公开作品可派生带原作署名的 Create 草稿。

## 草稿内容审核

- 人工审核条目记录自动审核涉及的创意文字或附件。旧记录可以查阅原文和附件，历史触发原因缺失时在界面标明。供应商错误继续沿用分析任务重试。
- 审核详情的附件由管理员会话授权，只读取待审草稿中关联的就绪附件，并校验对象大小和摘要。通过审核时恢复原分析任务，拒绝时将审核说明传给该草稿的创作者。

## 创作进度面板

- 创作页的进度面板显示内容审核、读取附件、规则提取及规格确认。分析接口根据执行标识、审核时间和素材理解检查点返回当前阶段。创作者确认生成后，同一面板显示生成任务的阶段、日志及结果。
- 「确认玩法规格」通过创作页内的模态弹窗处理。问题和可选答案来自共享玩法规格，旧规格仍可自由回复。关闭弹窗会保留当前回答。提交后将回答并入创意，连同原附件重新审核与分析。规格就绪时，弹窗提供更新摘要、完整规格及确认生成入口。[玩法确认弹窗](../apps/web/app/create/gameplay-confirmation.tsx) · [玩法规格](../packages/shared/src/gameplay-spec.ts)

## 自定义玩法试玩与返修

- 自定义玩法在策划阶段根据确认规格生成并持久化浏览器用例。代码 Agent 与试玩执行器读取相同的用例，候选返修沿用原断言。策划只向测试 Agent 提供规则、输入、初始状态和结束条件。旧任务可以从已有检查点恢复。[用例策划](../apps/worker/src/custom-game-check-planning.ts)
- 已确认的有终点玩法独立策划通关和失败场景。失败用例要求判负后重开并观察初始状态。其余规则分批生成，各批校验通过后合并为一份验收用例。[用例策划](../apps/worker/src/custom-game-check-planning.ts)
- 自定义任务的尝试总时限为 12 分钟，代码生成请求最多 3 分钟。任务投递或恢复继续使用同一次尝试的总时限。[任务消费者](../apps/worker/src/generation-consumer.ts) · [代码生成](../apps/worker/src/custom-game-generation.ts)

- 测试 Agent 对用例逐步校验，收到具体错误后可以修订一次。仍无有效用例时记录 `invalid_test_cases`，用户可以沿用原输入重试。浏览器观测到断言失败时，代码返修反馈包含规则、步骤、预期和实际结果。隔离服务异常沿用后台任务恢复。[测试节点](../apps/worker/src/custom-game-test.ts)
- 通用试玩支持游戏区域内的精确名称按钮和画布相对坐标，使用 Playwright 鼠标输入。等待步骤推进隔离浏览器内的时钟，并执行其间的计时器和动画帧。每步最多推进 60 秒，整套最多推进 300 秒。试玩进程受 90 秒真实时限约束。[用例契约](../packages/shared/src/custom-game-checks.ts) · [浏览器执行器](../infra/game-check/custom-browser.mjs)

- 测试规划请求优先使用从共享用例契约导出的严格 JSON Schema。供应商明确拒绝该格式时，改用携带同一份 schema 的 JSON 对象请求。两种响应均通过本地 Zod 和场景语义校验。通关批次最后一步同时验证赛果和可见胜利文字。[用例策划](../apps/worker/src/custom-game-check-planning.ts)
- 测试规划指明等待、点击和观察对虚拟时钟的影响。依赖时间推进的机制在触发操作后安排有限等待，并在等待步骤检查可见状态。规划同时要求各批次对同一 HUD 值使用一致的精确文案。[用例策划](../apps/worker/src/custom-game-check-planning.ts)
- 《晶核守卫》从 Create 的原始塔防创意生成。任务 `b08d53fd-6382-49e5-b5ea-23f1246dfcf2` 的晶核扣血用例在开波后等待 4500 毫秒。隔离浏览器验收通过并登记自定义版本 `d761ce6a-025e-4689-b81d-8816a419bab9`，随后通过发布检查。匿名访客从 Home 搜索进入 Play，完成三波并观察到胜利。浏览器从 MinIO 获取该版本的 manifest 与 bundle。候选通过代码绘制游戏画面，版本资源索引登记了一个 bundle。

## 游戏截图封面

- 发现、作品详情、收藏和 Play 使用当前公开版本的游戏截图。生成结果、草稿和发布预览读取对应私有版本的截图。Web 在读取对象前检查版本归属或公开状态，对已登记的验收截图校验摘要，并返回 PNG。[封面读取](../apps/web/src/games/artifact-access.ts)
- 预设和自定义玩法复用隔离浏览器保存的验收画面。旧版本可以运行 `docker compose exec -T worker pnpm --filter @supernova/worker backfill:covers`。命令核对已登记清单及其资源的摘要，在隔离运行器中启动游戏并保存可重跑的版本截图。[旧版本补拍](../apps/worker/src/backfill-covers.ts)
