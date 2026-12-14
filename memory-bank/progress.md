# 开发进度

## 2026-12-14 · 第 01 步 · 核对开发依据

- 阅读了 `memory-bank` 中的全部文档和仓库指南，核对了设计文档、技术栈、实施计划与架构记录的路径。
- 对照设计与技术栈，确认了 LangGraph.js 和 pg-boss 的编排分工，以及 Phaser 游戏包从对象存储动态加载的方式。
- 用户已确认第 01 步验收通过。当前完成范围为开发依据核对与文档记录。
- 下一项为第 02 步「建立 TypeScript 工作区」。 [实施计划](./implementation-plan.md)

## 2026-12-14 · 第 02 步 · 建立 TypeScript 工作区

- 建立 pnpm 工作区，包含 Next.js Web、独立 Node.js Worker 和共享 Zod schema 包。根构建按工作区依赖顺序执行。
- 在干净副本中按锁文件安装并构建成功。Worker 入口能输出通过共享 schema 校验的服务标识。Vitest 通过 3 个用例，Playwright 使用本机 Chrome 通过 1 个首页冒烟测试。
- 用户已确认第 02 步验收通过。下一项为第 03 步「启动本地服务」。 [实施计划](./implementation-plan.md)

在普通 PowerShell 中，可用 Node.js 24 和 npm 调用锁定的 pnpm 版本。浏览器测试使用本机 Chrome。

```powershell
npm.cmd exec --yes --package=pnpm@11.25.0 -- pnpm install --frozen-lockfile
npm.cmd exec --package=pnpm@11.25.0 -- pnpm build
npm.cmd exec --package=pnpm@11.25.0 -- pnpm test
$env:SUPERNOVA_BROWSER_CHANNEL = 'chrome'
npm.cmd exec --package=pnpm@11.25.0 -- pnpm test:e2e
```

## 2026-12-14 · 第 03 步 · 启动本地服务

- 建立 Docker Compose 本地环境和配置模板，包含 Web、Worker、PostgreSQL、MinIO、独立 Caddy 运行域及 Mailpit。
- 使用新的 Compose 项目及空数据卷启动，六项服务全部健康。Web 与运行域在不同来源上响应。Worker 成功查询 PostgreSQL，MinIO 写入并读回测试对象，Mailpit 收到本地 SMTP 测试邮件。
- 空环境文件触发了明确的必填变量错误。工作区构建及现有 3 个 Vitest 用例通过。
- 下一项为第 04 步「实现邮箱注册」。

## 2026-12-14 · 第 04 步 · 实现邮箱注册

- 新增邮箱注册页面和后端操作。保存规范化邮箱，使用 Argon2id 哈希密码，在同一事务创建用户和凭据。
- 在新的 Compose 项目和空 PostgreSQL 数据卷上完成自动迁移。通过 Chrome 并发提交同一邮箱的大小写变体，验证一次成功、一次提示重复。数据库中只有一条账号及凭据记录，密码字段为 Argon2id 哈希，邮箱验证时间为空。
- 下一项为第 05 步「实现站内会话与受保护页面」。

## 2026-12-14 · 第 05 步 · 实现站内会话与受保护页面

- 增加邮箱密码登录、退出及数据库会话。Create 与「我的作品」使用服务端会话检查，登录后返回原入口。
- Compose 构建和迁移通过。Chrome 端到端验证两处入口的匿名跳转、登录回跳、刷新保持会话、退出后服务端撤销会话，以及外部回跳地址被拒绝。
- 下一项为第 06 步「实现邮箱验证」。

## 2026-12-14 · 第 06 步 · 实现邮箱验证

- 注册后发送验证邮件。未验证用户在 Create 可以请求重发，验证后可进入已验证状态。生成请求本身将在生成任务提交步骤接入。
- Compose 构建和迁移通过。Chrome 与 Mailpit 验证了注册邮件送达、验证前后的 Create 状态、重发限频、有效链接及拒绝过期、已消费和其他用途的令牌。
- 下一项为第 07 步「实现密码重置」。

## 2026-12-14 · 第 07 步 · 实现密码重置

- 登录页新增密码重置入口。存在和不存在的邮箱收到同一页面回执。密码重置链接通过 SMTP 发出，令牌有效期为 30 分钟，每个账号至少间隔一分钟才能重发。
- Compose 构建和 3 项 Vitest 测试通过。Chrome 和 Mailpit 验证邮件送达、统一回执、重发限频、过期与已使用链接被拒绝，以及重置后旧密码和现有会话失效、新密码可登录。
- 下一项为第 08 步「接入 Google 登录」。

## 2026-12-14 · 第 08 步 · 接入 Google 登录

- 使用 openid-client 实现 Google 授权码登录，校验浏览器绑定、state、PKCE、nonce 和 ID Token 签名。按 Google 主体标识复用用户账号。
- Docker 构建与数据库迁移通过。使用本地签名 OIDC 服务验证首次及再次授权、同一主体复用、登录回跳、取消授权、过期与重复回调。
- 真实 Google 账号联调留待试用环境。下一项为第 09 步「接入 GitHub 登录」。

## 2026-12-14 · 第 09 步 · 接入 GitHub 登录

- 通过 Arctic 完成 GitHub 授权码交换，使用 GitHub 的数字用户 ID 关联账号。有已验证主邮箱时保存该邮箱，无已验证主邮箱也可登录并访问 Create。
- 工作区构建及 3 项 Vitest 测试通过。本地 GitHub 替身验证首次登录、再次授权复用账号、两种邮箱状态和重复回调拒绝。
- 真实 GitHub 账号留待试用环境联调。Arctic 当前版本在 npm 上标记为已弃用。下一项为第 10 步「实现第三方账号绑定」。

## 2026-12-14 · 第 10 步 · 实现第三方账号绑定

- 账号设置提供 Google 和 GitHub 的显式绑定入口。绑定尝试关联发起时的会话，回调在事务内检查并写入关联。
- Docker 构建和数据库迁移通过。用本地 GitHub 替身和两组邮箱账号验证同邮箱冲突、切换会话后拒绝绑定、并发仅一方绑定成功，以及成功后通过第三方再次登录。
- 下一项为第 11 步「建立作品和版本数据模型」。
