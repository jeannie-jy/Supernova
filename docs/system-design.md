# Supernova 系统设计

Supernova 让创作者用文字、文档、图片和视频描述游戏，在桌面浏览器中试玩并发布单人 2D 作品。预设路线提供俯视角收集、生存和侧视角平台跳跃，自定义路线可以表达预设之外的规则。

## 1. 系统架构

```mermaid
flowchart LR
    Creator["创作者浏览器"] --> Web["Next.js Web · Create / 我的作品 / 治理"]
    Player["访客浏览器 · Home / Play"] --> Web
    Web -->|"业务事务与入队"| PG[("PostgreSQL · 业务数据 / pg-boss / 检查点")]
    PG -->|"分析、生成、发布队列"| Worker["Node.js Worker · LangGraph"]
    Worker --> PG
    Worker --> Models["Responses API / 生图 / 转写 / 内容审核"]
    Worker --> Parser["附件解析容器"]
    Worker --> Build["自定义构建容器"]
    Worker --> Check["隔离 Playwright 试玩容器"]
    Web -->|"签发对象短时授权"| Store[("S3 兼容对象存储 · 本地 MinIO")]
    Creator -->|"签名直传附件"| Store
    Worker -->|"读取私有附件 / 写入版本产物"| Store
    Player -->|"获取版本 manifest"| Store
    Player -->|"启动 sandbox iframe"| Runtime["Caddy · 独立运行域"]
    Runtime -->|"读取 bundle 与素材"| Store
    Runtime -->|"就绪、分数、胜负与错误"| Player
    Web --> Mail["SMTP · 本地 Mailpit"]
    Web --> OAuth["Google / GitHub OAuth"]
```

Web 接收创作请求和发布操作，Worker 在后台处理耗时较长的任务。两者分进程运行。附件解析、编译和试玩分别在只读容器内执行，各有独立的内部网络和资源限额。本地 Web、游戏运行域和 MinIO 分别监听回环端口 3000、8080 和 9000。文字和视觉任务可接入独立 Responses 网关。按环境配置，Worker 还可调用 DashScope 生图与转写，以及阿里云内容安全服务。 [Compose](../compose.yaml) · [Worker 装配](../apps/worker/src/generation-pipeline.ts) · [技术选型](../memory-bank/tech-stack.md)

## 2. 核心接口

创作者登录后可以上传素材和编辑草稿。分析、生成与重试还要求邮箱已验证，或账号已关联 OAuth 身份。服务端会核对私有数据的归属，并在相关写入接口检查请求来源和输入格式。下表中的花括号表示路径或查询参数。 [HTTP 路由](../apps/web/app/api/) · [生成请求校验](../apps/web/src/generation/request.ts)

| 入口 | 调用者与输入 | 成功结果与主要失败 |
| --- | --- | --- |
| `POST /api/uploads` | 创作者提交文件名、字节数和 SHA-256 | `201` 返回上传 ID、签名地址和必要请求头。超大为 `413`，格式不支持为 `415` |
| `POST /api/uploads/{id}/complete` | 上传所有者确认对象已写入 | `200` 表示可引用，`422` 表示文件尚不可用或校验失败，越权或不存在为 `404` |
| `POST /api/gameplay-analyses` | 创作者提交创意、附件 ID 及用途，目标作品可为空 | `202` 返回分析 ID。附件无效为 `422`，超限为 `429`，队列不可用为 `503` |
| `GET /api/gameplay-analyses?id={id}` | 分析所有者轮询 | 返回状态、当前阶段，规格就绪后返回服务端路线判断。无法读取时返回 `404` |
| `POST /api/generation-tasks` 或 `POST /api/games/{gameId}/generation-tasks` | 创作者提交草稿、`analysisId` 和 `idempotencyKey`。已有作品入口校验归属 | `202` 返回任务、作品和尝试 ID。分析失效或幂等键冲突为 `409`，自定义未授权为 `403`，额度不足为 `429` |
| `GET /api/generation-tasks/{taskId}` | 任务所有者按尝试及事件游标查询 | 返回尝试、阶段、增量事件及关联版本，任务不可见为 `404` |
| `POST /api/generation-tasks/{taskId}/retry` | 所有者请求用原输入重试 | `202` 返回尝试 ID。已有活动尝试时返回同一尝试。不可重试、权限变化或额度不足分别返回相应错误 |
| `POST /api/games/{gameId}/versions/{versionId}/generation` | 版本所有者用 `save` 保存编辑草稿，或用 `regenerate` 提交与原输入匹配的分析 ID 和幂等键 | 保存返回 `200`，重新生成返回 `202` 和任务标识。无权访问或版本不存在为 `404` |
| `GET /api/games/{gameId}/play` 与 `GET /api/games/{gameId}/versions/{versionId}/preview` | 访客取得当前公开版本，或所有者取得指定私有版本 | `200` 返回版本、授权票据、manifest 地址和校验值。不可访问为 `404` |
| `POST /api/runtime/resources` | 播放器提交启动票据和所需相对路径 | `200` 返回已登记对象的短时地址。票据、路径或当前访问资格失效时返回 `403` |
| `POST /api/games/{gameId}/play` | 播放器凭票据上报启动结果 | `204` 受理，`403` 拒绝。公开游玩登记按作品和会话去重 |

- Google、GitHub 通过 `/auth/oauth/{provider}/start` 和 `/auth/oauth/{provider}/callback` 发起与完成授权。邮箱登录、注册、找回密码和验证走页面表单。 [OAuth 路由](../apps/web/app/auth/oauth/) · [认证服务](../apps/web/src/auth/)
- 发布和更新提交走「我的作品」发布页面的 Server Action，下架走「我的作品」操作，Remix 走作品详情页操作。公开作品的点赞、收藏和举报也走服务端交互。治理操作在 `/admin` 使用独立管理员会话，处理待审、举报、限制公开及可重试任务。 [发布服务](../apps/web/src/games/publication.ts) · [Remix 服务](../apps/web/src/games/remix.ts) · [治理服务](../apps/web/src/games/governance.ts)

## 3. 数据模型

| 实体 | 关系和约束 |
| --- | --- |
| `users`、`oauth_identities`、`sessions` | 邮箱唯一且可空。OAuth 提供方与外部主体标识绑定站内用户，同一个用户每个提供方最多一个身份。站内会话保存令牌摘要。管理员会话单独保存 |
| `uploads`、`gameplay_analyses` | 上传与分析属于用户。上传按 `pending → ready / rejected` 变化。分析记录冻结输入、附件绑定及摘要、能力表版本、规格摘要和审核信息，可关联目标作品。一次分析最多关联一个生成任务。分析状态为 `pending / needs_review / rejected / failed / ready` |
| `generation_tasks`、`generation_attempts` | 任务绑定作品及提交者，提交者与幂等键组合唯一。一次任务可以有多次尝试，尝试编号在任务内唯一。同一任务最多一个 `pending` 或 `running` 的尝试。租约代数和到期时间控制 Worker 写入 |
| `generation_stage_results`、`agent_events`、`agent_usage` | 阶段结果可在恢复时复用，事件按尝试和序号读取，用量可归属分析或尝试。已关联分析从同一账本事件汇总一次 |
| `games`、`game_versions` | 一个作品可以有多个独立版本。每个尝试最多登记一个版本，版本号在作品内唯一。复合外键限制公开版本指针只能指向该作品的版本。作品可通过来源版本关联 Remix |
| `publication_requests`、`input_reviews`、`moderation_actions` | 发布请求绑定作品、版本、提交修订号和公开资料。输入审核可以暂停和恢复尝试。治理操作记录目标、动作及原因 |
| `game_reports`、`game_plays`、`play_launches` | 举报与启动记录可追溯到指定版本。举报按提交者、版本和原因去重，游玩计数按作品和会话去重 |

任务和尝试通常从 `pending` 进入 `running`，最终标为 `succeeded` 或 `failed`。发布请求先从 `pending` 进入 `checking`，检查结果可以是通过、拒绝或转人工审核，对应 `approved`、`rejected` 和 `needs_review`。如果申请所依据的发布修订已经过期，服务端将它标为 `superseded`。作品本身可处于草稿、公开、下架或平台限制状态。发布通过后，服务端在同一事务中更新作品可见性、公开资料和版本指针。 [Drizzle 表定义](../apps/web/src/db/schema.ts) · [迁移目录](../apps/web/drizzle/) · [草稿审核字段迁移](../apps/web/drizzle/0026_draft_review_details.sql)

## 4. Agent 工作流

```mermaid
flowchart TD
    Draft["Create 草稿与附件"] --> Review["分析队列 · 审核 / 隔离解析"]
    Review -->|"待审"| Manual["管理员审核"]
    Manual -->|"批准后恢复原分析"| Understand["素材理解与玩法规格提取"]
    Review -->|"通过"| Understand
    Review -->|"拒绝"| Stop["记录失败或拒绝原因"]
    Manual -->|"拒绝"| Stop
    Understand --> Match["服务端按规格匹配能力表"]
    Match -->|"核心规则不明确"| Clarify["创作者补充后重新分析"]
    Clarify --> Draft
    Match -->|"路线可用"| Confirm["创作者确认 · 冻结规格并原子入队"]
    Confirm --> Route{"按任务协议分流"}
    Route -->|"预设 v1"| Preset["映射配置并生成预设规则"]
    Route -->|"自定义 v2"| Custom["策划玩法并预先策划试玩用例"]
    Custom --> Code["生成或返修 TypeScript"]
    Preset --> Build["素材生成与审核 · 构建"]
    Code --> Build
    Build --> Test["隔离试玩与证据采集"]
    Test -->|"预算内可修复"| Route
    Test -->|"通过"| Version["写入并校验对象 · 登记私有版本"]
    Test -->|"修复耗尽"| Stop
    Version --> Publish["创作者发起发布 · 队列复核证据和内容"]
```

- **分析和确认**　分析任务有独立队列与状态。可复用已通过的审核和素材理解结果。Web 按规格与能力表决定路线，确认时再次校验输入、附件归属、规格摘要和自定义权限。同一分析的并发确认复用已关联任务。 [分析服务](../apps/web/src/generation/gameplay-analysis.ts) · [分析 Worker](../apps/worker/src/gameplay-analysis.ts) · [玩法规格](../packages/shared/src/gameplay-spec.ts)
- **生成与修复**　pg-boss 负责投递、并发和延迟重试。LangGraph 按尝试 ID 保存检查点，租约保护副作用与终态。已确认任务在规划、候选、测试和登记之间核对同一规格摘要。自定义策划先保存试玩用例，生成和返修使用同一组断言及上一版候选。测试失败可回到生成节点，初次候选后最多自动返修两轮。 [工作流](../apps/worker/src/generation-workflow.ts) · [用例策划](../apps/worker/src/custom-game-check-planning.ts) · [冻结规格](../apps/worker/src/frozen-gameplay.ts)
- **试玩与发布证据**　有终点玩法检查通关、失败和重开。无尽蛇还使用可控时钟、按键及棋盘画布观测来验证增长、补果、里程碑后继续游玩和碰撞。通过后记录版本对应的 bundle、截图及规格摘要，供发布 Worker 复核。旧任务按原协议和既有记录恢复。 [试玩节点](../apps/worker/src/custom-game-test.ts) · [版本登记](../apps/worker/src/finalize-game.ts) · [发布消费者](../apps/worker/src/publication-consumer.ts)

## 5. 远端产物协议

Worker 为每个版本使用独立的对象存储目录 `games/{gameId}/versions/{versionId}/`。它先上传 bundle 和素材，再写入 `manifest.json`。读回文件并核对字节数和 SHA-256 后，Worker 才会登记版本。候选源码和验收截图保存在私有路径下。 [对象写入](../apps/worker/src/version-artifacts.ts) · [版本登记](../apps/worker/src/finalize-game.ts)

| 项目 | 契约 |
| --- | --- |
| manifest | `schemaVersion` 与 `runtime.protocolVersion` 一致，当前支持 `1`、`2`。`runtime.id` 为 `phaser`。包含作品与版本标识、一个入口和素材清单 |
| 入口 | `bundle/` 下的相对 JavaScript 路径，记录媒体类型、字节数及 SHA-256 |
| 素材 | `assets/` 下的相对路径，记录素材 ID、媒体类型、字节数、摘要及是否必需。素材 ID 和路径各自唯一，最多 100 条 |
| v1 | 固定规则驱动的 Phaser 产物。入口通过浏览器完整性校验 |
| v2 | 自定义 Phaser 入口。运行帧读取并核验 bundle 与资源，随后通过 Blob 地址交给游戏 |

访客打开 Play 时，服务端为当前公开版本签发票据。创作者打开 Preview 时，服务端先检查指定版本是否属于该创作者。播放器读取 manifest，核对摘要、作品和版本，然后用票据换取 bundle 和素材地址。运行帧加载资源后，通过消息通道回报就绪、分数、胜负或错误。票据默认有效 90 秒，兑换资源时服务端会再次检查公开版本或预览资格。作品下架或受限后，服务端停止签发新地址，已经签发的地址到期后失效。 [共享契约](../packages/shared/src/game-contract.ts) · [资源授权](../apps/web/src/games/artifact-access.ts) · [播放器](../apps/web/src/games/player.tsx) · [运行帧](../infra/runtime/public/runner.js)

## 6. 安全、配额与失败恢复

- **权限与隔离**　用户、管理员和运行帧使用各自的会话或授权边界。上传限制文档、图片和 MP4，签名绑定字节数、媒体类型及摘要，确认后再供分析使用。文档和媒体在隔离容器解析。模型输出经共享 schema 校验，自定义构建和试玩使用受限依赖、文件路径、时限与进程配额。公开 iframe 通过 CSP、Permissions Policy 和消息通道限制资源和能力。 [上传服务](../apps/web/src/uploads/service.ts) · [共享上传格式](../packages/shared/src/attachments.ts) · [运行域策略](../infra/runtime/Caddyfile)
- **默认限额**　每账号每小时 8 次分析、同时 2 项。生成默认每日 10 次、同时 2 项。自定义另有每日 3 次、同时 1 项的约束，入口默认关闭，启用时校验名单。分析和一般生成每次最多 120 次供应商调用，自定义生成另受 60 次限制。分析单次执行时限为 240 秒，预设尝试总时限为 8 分钟，自定义为 12 分钟。 [环境配置](../.env.example) · [调用预算](../apps/worker/src/model-budget.ts) · [尝试时限](../apps/worker/src/generation-consumer.ts)

| 触发场景 | 恢复与用户结果 |
| --- | --- |
| 重复确认、重试或队列重投 | 事务检查分析关联、幂等键和活跃尝试。Worker 通过租约、检查点和已登记记录抑制重复写入。符合条件的用户重试新建尝试并保留原规格 |
| 审核需人工决定或输入冲突 | 审核条目进入治理，批准可继续原分析或尝试。草稿冲突在 Create 提示补充，修改后重新分析。拒绝保留可展示的原因 |
| 供应商或隔离服务暂时失败 | 队列按重试预算退避。已保存的检查点可复用，重试耗尽后写入失败。确认的超额、审核拒绝和无效产物有对应终态 |
| 编译、玩法或用例失败 | 诊断关联规则及步骤，受限返修。用例校验允许有界修正，无法得到有效用例时记录 `invalid_test_cases`，可用原输入重试 |
| 部分对象写入或发布竞态 | 条件写入与读回复核支持重放。版本登记以尝试唯一约束去重。过期发布决定由修订号拦截 |
| Play 资源授权或加载失败 | UI 提示错误并提供重试。重试重新核对访问资格、加载 manifest 和兑换资源。游玩上报按会话去重 |

[生成租约](../apps/worker/src/generation-lease.ts) · [发布状态](../apps/worker/src/publication-consumer.ts) · [播放状态](../apps/web/src/games/player.tsx)

## 7. 验收进展与已知问题

### 本地已跑通两条生成路线

在 Compose 中用真实供应商生成并发布了一款预设横版游戏，以及一款同时使用文字、文档、图片和有声视频的无尽游戏。验收覆盖了 MinIO 资源加载、bundle 加载失败后的重试、匿名访问私有预览被拒、Remix 署名，以及模拟暂时故障后的生成重试。之后的提交补充了草稿审核详情、规格确认弹窗和生成前的试玩用例策划。 [验收记录](../memory-bank/progress.md) · [后续实现](../memory-bank/architecture.md)

### 多种玩法的生成稳定性仍待验证

现有记录里，俯视角收集、平台跳跃、重力翻转与钥匙门锁、限步推箱和无尽贪吃蛇都有成功样本。无尽贪吃蛇在正式通过前，曾遇到试玩误判以及任务耗尽时限的情况。目前的样本主要用于打通流程和排查问题，各类玩法在不同提示词、附件组合和多次独立生成下的通过率仍需测量。后续可按玩法复测，记录首次通过率、返修后通过率、失败阶段和每次成功的成本。 [验收记录](../memory-bank/progress.md) · [历史测量](../memory-bank/cost-measurement.md)

### 试用部署和交付验收待完成

需要在试用环境验证真实 Google 和 GitHub 授权、事务邮件、独立运行域、服务重启恢复和交付演示。上线配置落定后，还需核对实际权限与存储恢复流程。 [实施计划](../memory-bank/implementation-plan.md)

### Worker 异常退出后的任务恢复待演练

分析有超时、过期判断和重试，生成靠租约和检查点恢复。当前 Worker 健康端点主要检查数据库连通性。部署演练还需确认 Worker 突然退出后，队列与业务状态能在可接受的时间内恢复或结束，以及任务长时间排队时能否触发告警。 [分析状态](../apps/web/src/generation/gameplay-analysis.ts) · [健康端点](../apps/worker/src/index.ts)

### 全站预算控制待落实

第 75 步的调试样本有 3 个成功任务，已知费用为 USD 0.848456 和 CNY 1.525200，另有 6 次调用待对账。按这批样本推算，200 次成功生成的已知费用为 USD 56.56 和 CNY 101.68，美元部分超过已确认的试用预算。系统已限制账号用量和单次任务调用数，供应商对账和全站预算达到阈值后的处置仍待落实。 [成本测量](../memory-bank/cost-measurement.md)

### 对象存储的生产权限和恢复待验证

本地 Web 和 Worker 共用 MinIO 凭据。生产环境需验证各服务只拥有所需权限，清理孤立对象时也要确认相关版本和任务已经没有引用。备份恢复演练应同时检查数据库与对象存储，并实际打开恢复后的公开版本。 [本地部署](../compose.yaml)

### 游戏启动后失去响应的恢复体验待验证

公开 Play 已有启动超时提示和手动重试。游戏报告就绪后如果失去响应，还需要在访客浏览器中验证能否退出、重开，以及宿主页面能否继续操作。 [播放器](../apps/web/src/games/player.tsx)
