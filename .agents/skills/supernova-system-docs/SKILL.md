---
name: supernova-system-docs
description: Generate or refresh Supernova's implementation-backed system design document at docs/system-design.md. Use for requests to document the system architecture, core interfaces, data model, Agent workflow, artifact protocol, security boundaries, or known issues.
---

# Supernova 系统设计文档

从仓库根目录执行。默认以中文更新 `docs/system-design.md`，目录不存在时创建。已有文档有人工补充的背景或决策时，保留仍适用的内容，并用当前证据修正过时描述。用户只要求审阅或只读分析时，直接汇报发现。

## 核对依据

1. 阅读 `AGENTS.md` 及 `memory-bank/` 中的设计、架构、实施计划和进度记录。涉及技术选型或用量时核对 `tech-stack.md` 和 `cost-measurement.md`。检查当前提交与工作区变更，以便说明文档基于哪个版本。使用实现和迁移确认当前行为，用验收记录说明验证范围，用计划说明后续目标。
2. 从正常入口追踪 Create、生成、发布和 Play。先用 `rg --files` 确认文件位置。核心 HTTP 路由查 `apps/web/app/api/`，页面操作查对应页面和服务端动作，数据约束查 `apps/web/src/db/schema.ts` 和 `apps/web/drizzle/`。Agent 分析、生成、队列消费和发布查 `apps/worker/src/`。
3. 核对 `packages/shared/src/` 中的玩法规格和 manifest 契约，追踪版本写入、资源授权及 `infra/runtime/` 中的播放器协议。对照 `compose.yaml` 和 `infra/` 说明服务、网络和隔离边界。引用配置名和安全默认值时，以模板或源码为准。记录公开接口和约束时使用脱敏示例，省略凭据、私有输入和签名参数。

## 组织输出

- **系统架构**用 Mermaid 展示浏览器、Web、Worker、PostgreSQL、外部供应商、隔离服务、对象存储和独立运行域。标明主链路与当前部署边界。
- **核心接口**列出入口、方法或调用方式、调用者、关键输入输出、权限及主要失败结果。标明通过 Next.js Server Action 调用的操作。
- **数据模型**描述用户、上传、玩法分析、任务与尝试、作品与版本、发布和审核的关系，标明关键外键、唯一约束、状态转换和幂等边界。必要时用 Mermaid ER 图。
- **Agent 工作流**说明多模态输入、审核与澄清、预设和自定义分支、生成、测试修复与登记。注明 pg-boss 投递、LangGraph 检查点、执行权和重试各自的职责。
- **远端产物协议**说明 manifest 和运行协议版本、对象路径、摘要校验、签名授权、预览与公开 Play 的加载顺序，以及下架对已签发地址的影响。
- **安全与失败恢复**说明权限、附件处理、模型输出校验、沙箱、审核、配额及用量。针对关键故障写出触发条件、恢复动作、用户可见结果和重复执行的影响。
- **已知问题与验证**区分已实现、已验证和待实施。对每个实质问题记录影响与证据。历史故障以当前代码和最新验收状态为准，成本注明样本范围、币种和待核对项。

写入后核对 Markdown 和 Mermaid 结构、相对链接、核心接口与源码的一致性，以及样例脱敏情况。回复时链接输出文件，并注明本次使用的实现依据和实际验证范围。
