# supernova 技术栈选型

基于 [产品设计文档](./design-document.md)，面向单人短局 2D 游戏和小规模真实用户试用。推荐使用 TypeScript 单仓库、Next.js Web、独立 Node.js Worker、LangGraph.js、PostgreSQL 和 S3 兼容对象存储。Web 与 Worker 独立部署，共用类型和发布协议。

## 1. 推荐技术栈

| 层 | 选型 | 适用理由 |
| --- | --- | --- |
| 前端与 API | Next.js App Router、React、TypeScript、Tailwind CSS、Zod | Home、详情、Play、Create、我的作品和治理后台集中在一个 Web 应用。用 Route Handlers 处理 OAuth、任务与上传签名等接口。Zod 校验 API、Agent 输出和产物协议。 |
| 用户与会话 | PostgreSQL 会话、Argon2id、Google 采用 openid-client、GitHub 采用 Arctic | 现成协议库负责授权交换和校验，站内服务负责显式账号绑定与冲突处理。`/admin` 使用独立密码校验和管理员会话。 |
| 事务邮件 | Nodemailer 与 SMTP，本地使用 Mailpit | 统一发送邮箱验证与密码重置邮件。本地可在 Mailpit 中复验链接，试用环境配置实际事务 SMTP 服务。 |
| 业务数据 | PostgreSQL、Drizzle ORM 和 SQL 迁移 | 作品、版本、生成尝试、审核、用量与互动数据同库。用事务和唯一约束处理并发绑定、重复提交、游玩去重和版本切换。首版通过 `ILIKE`、`pg_trgm` 和标签索引支持搜索筛选。 |
| 异步执行 | 独立 Node.js Worker、pg-boss | 用 PostgreSQL 排队，支持限并发、到期回收和延迟重试。HTTP 提交返回任务 ID，Create 以短轮询增量读取已持久化的进度和日志。 |
| Agent 编排 | LangGraph.js `StateGraph`、PostgreSQL checkpointer | 用显式节点和条件边组织多个 Agent，支持从任务尝试的检查点恢复，并保留有限次测试修复循环。 |
| 模型与审核 | Responses API、阿里云百炼 DashScope、阿里云内容安全 | GPT-6.2 Sol 处理素材、策划和规则。百炼万相生成角色、道具和背景，千问 ASR 转写视频音轨。阿里云内容安全检查文本、图片和视频抽帧。 |
| 上传与对象存储 | AWS SDK for JavaScript v3、S3 兼容接口。本地 MinIO，线上优先托管 S3 兼容存储 | 浏览器用短时签名上传到私有区域，服务端在入队前确认对象归属与实际格式。文件可用原生文本读取和 PDF.js 提取文本，图片用 Sharp 规范化，视频用 FFmpeg/ffprobe 提取关键帧和音轨。对有声视频可转写后纳入素材理解与审核。 |
| 测试与观测 | Vitest、Playwright、Pino | 测图节点输入输出、任务恢复、端到端发布和 Play 网络来源。结构化日志以任务、尝试、节点和作品版本关联，平台数据库保存面向用户的进度与成本。 |
| 部署 | pnpm workspace、Docker Compose、Linux 长驻容器、Caddy | 本地一键启动 Web、Worker、PostgreSQL、MinIO 和运行域服务。真实试用将 Web 和 Worker 独立运行，可使用托管 PostgreSQL 与对象存储。应用域与游戏运行域使用独立源。 |

## 2. Multi-Agent 编排选型

| 方案 | 对 supernova 的适用性 |
| --- | --- |
| **LangGraph.js + pg-boss（推荐）** | LangGraph 描述生成步骤、条件分支与检查点，pg-boss 负责后台任务投递和 Worker 并发。两者可共用 PostgreSQL，通过不同 schema 管理各自的表。 |
| TypeScript 状态机 + pg-boss | 依赖更少。适合固定线性的生成流程。当前需要测试失败后的条件回路、进程重启续跑和节点级检查点，采用此方案需自行实现这些能力及其回归测试。 |
| Temporal + TypeScript SDK | 工作流级持久化、定时器和信号适合跨服务、长时间等待的复杂流程。若采用 Temporal，可由它承接队列与流程恢复。首版会增加 Temporal 服务或云产品，并需要遵守工作流确定性与部署版本规则。 |
| OpenAI Agents SDK 的 handoff、通用 Agent Harness | 适合 Agent 自主委派和工具调用。此项目的入队、审核、写入产物、扣用量与发布边界由平台控制，采用这类 Harness 仍需要持久任务与显式工作流层。 |

### 编排拓扑

```mermaid
flowchart TD
    A[输入审核与附件预处理] --> B[素材理解 Agent]
    B --> C[游戏策划 Agent]
    C --> D[游戏生成 Agent]
    D --> M[按需生图与素材审核]
    M --> E[结构校验与打包]
    E --> F[隔离测试与测试 Agent 诊断]
    F -->|通过| G[上传产物并登记版本]
    F -->|可修复且预算内| D
    F -->|不可修复或超限| H[记录失败]
    G --> I[私有预览]
```

- **明确 Agent 边界** 素材理解输出带附件 ID 的摘要，策划输出结构化玩法规格，生成 Agent 输出可构建的游戏定义，测试 Agent 根据 Playwright 验证结果给出结构化诊断。关键通过条件由校验器和自动化测试决定。预处理、写存储和登记版本由确定性节点执行。
- **按尝试保存检查点** 以生成尝试 ID 作为 LangGraph 的 `thread_id`，保存阶段状态、对象引用、预算和修复次数。大文件存对象存储，数据库只保留引用与必要摘要。首次版本建议最多两次自动修复，并为每次运行设置总时限和用量上限。
- **区分恢复、重试和重新生成** Worker 重启后从同一尝试上次保存的检查点恢复。可恢复失败的用户重试沿用任务的输入快照并创建新尝试。重新生成创建新任务和版本候选。自动恢复仅处理暂时性错误，审核拒绝或明确超限直接返回对应状态。
- **处理重投和部分失败** 创建任务、尝试和入队记录使用同一个 PostgreSQL 事务，通过 pg-boss 的事务数据库适配器入队。Worker 用尝试 ID 领取执行权，使用锁或带租约的条件更新防止重复执行。检查点之间可能重放，以稳定的步骤键读取已完成结果，费用记录按内部或供应商调用标识去重，上传使用独立版本路径。模型请求超时且供应商结果未知时记录不确定用量，按重试预算处理。
- **区分运行状态与产品状态** pg-boss 负责投递，LangGraph 保存执行游标，业务表保存任务与尝试状态、阶段事件、审核结果和费用。UI 从业务 API 读取结果。节点日志提供可读摘要、错误类型和时间，附件原文、模型密钥和授权令牌保留在对应的受控存储中。

## 3. 运行时选择

**推荐受限的 2D 游戏规则 + Phaser + esbuild。** 生成 Agent 输出由 Zod 校验的版本化游戏定义，描述场景、实体、控制方式、碰撞和胜负条件。平台使用固定的 TypeScript 入口与 Phaser 运行时，将规则编译进每个作品独立的浏览器 bundle。图片和音频等资产作为独立对象，由 manifest 指向。首版明确支持的玩法原语，遇到未支持的机制时向创作者提示。

平台跳跃使用 Phaser Arcade Physics 的重力、跳跃和平台碰撞。生图由编排器在规则与图片需求通过校验后按需调用。按尝试和素材需求复用已审核的生图结果，降低修复循环重复调用的成本。模型用量单独记录文字、视觉、转写和生图类别。

游戏由独立运行域的 sandboxed iframe 加载，宿主只接收经过校验的就绪、结束和错误消息。构建与 Playwright 验证使用限时、限资源的隔离执行环境。浏览器仅允许访问用于游戏分发的资源端点。受限规则能减少模型生成结果的差异，并使 Remix 改动可审计。它的取舍是新增玩法需要扩展规则与运行时。

第 52 步后的自定义玩法使用 Phaser 与 TypeScript。策划 Agent 输出可验证的玩法规格，代码生成 Agent 产出 TypeScript 模块，测试 Agent 产出受控的交互描述。LangGraph.js 与 pg-boss 继续负责分支、修复和恢复。V1 规则路径和自定义路径共用对象存储与版本登记，manifest 用运行协议标明加载方式。

构建服务用独立、无外网的临时执行环境运行锁定版本的 esbuild，并预装平台 SDK 和 Phaser。测试运行器单独驱动 Playwright，用实际输入和画面或交互状态检查玩法。公开 Play 在独立站点的 sandboxed iframe 执行经验证的 bundle，资源只从该版本已登记的分发地址加载。源码和测试证据独立私有保存，发布依据绑定到具体版本。[自定义玩法实施](./implementation-plan.md#七自定义玩法)

第 69–75 步沿用 Next.js、PostgreSQL、LangGraph.js、pg-boss 和共享 Zod 契约。新增可恢复的草稿分析，确认后由服务端按版本化能力表选择现有生成分支。Playwright 按规格的结束方式验证，并从通过断言的画面提取审核证据。[玩法理解与验收](./design-document.md#9-玩法理解分流与验收)

## 4. 产物、发布和治理

- 使用 `games/{gameId}/versions/{versionId}/` 存放 `manifest.json`、`bundle/` 和 `assets/`。manifest 带协议版本、入口、素材引用及完整性信息。上传并验证所需对象可读后，在数据库事务内登记版本及产物 key，再标记生成成功。清理长期未登记且无任务正在使用的产物。
- 发布检查通过后，在事务中更新作品的公开版本指针，并复核作品下架与平台限制状态。Play 按指针取得该版本的 manifest，再通过 HTTP 请求 bundle 和实际素材。私有预览校验归属，公开分发使用短时资源授权。下架后停止签发访问授权，已发出的地址在有效期结束后失效。
- 原始附件、生成产物与可公开分发的资源分别设置访问策略。签名上传完成后，按体积、格式、视频时长和资源额度校验。对素材解析和沙箱验证设置独立的时间、CPU 和内存限制。
- PostgreSQL 保存 Agent 用量与按价格表计算的估算成本。记录模型、计价版本和币种，覆盖失败与重试，缺失用量单独标记。治理后台读取审核、失败任务与成本摘要。先在业务日志测量排队、模型、打包、验证和上传耗时，再根据瓶颈扩充 Worker。

## 5. 首个验证切片

1. 提交包含文字、文件、图片和视频的输入，实际运行一次 Multi-Agent 流程。核对每种附件的引用、节点日志及用量。
2. 模拟可修复的测试错误，观察一次修复回路。在步骤结束后重启 Worker，验证恢复、重复投递处理与费用记录。
3. 预览并发布生成作品。在 Play 的浏览器 Network 面板验证 manifest、bundle 和至少一个实际素材来自对象存储。阻断 bundle 后确认错误态，恢复后重新加载。
4. 验证普通用户与 `/admin` 会话隔离、Google 和 GitHub 账号绑定、模型调用额度、产物审核及治理下架后的访问行为。

## 参考资料

- 工程架构、接口和状态约束见 [系统设计](./design-document.md#系统设计)。
- [LangGraph.js 持久化](https://docs.langchain.com/oss/javascript/langgraph/persistence) · [Durable execution](https://docs.langchain.com/oss/javascript/langgraph/durable-execution)
- [pg-boss](https://github.com/timgit/pg-boss) · [Temporal TypeScript](https://docs.temporal.io/develop/typescript)
- [OpenAI Responses API](https://platform.openai.com/docs/api-reference/responses) · [Moderation](https://platform.openai.com/docs/guides/moderation)
