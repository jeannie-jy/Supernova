# 第 52 步 · 生成成本测量

已实测文字收集、带参考图的平台跳跃和带语音 MP4 的生成，三类任务均通过私有预览。内容安全费用、试用人数、每人每月成功生成次数及预算待确认。

## 配置百炼

在项目根目录的本地 `.env` 填写 `DASHSCOPE_API_KEY`。如使用北京地域业务空间专属域名，再填写 `DASHSCOPE_WORKSPACE_ID`。填写 `ALIBABA_CLOUD_ACCESS_KEY_ID` 和 `ALIBABA_CLOUD_ACCESS_KEY_SECRET` 接入阿里云内容安全，公司 Responses 网关凭据用于文字和视觉。使用这三组配置时，`OPENAI_API_KEY` 可留空。更新配置后重建 Worker。[环境变量示例](../.env.example) · [创建百炼 API Key](https://help.aliyun.com/zh/model-studio/get-api-key)

## 采样

1. 配置试用环境的供应商凭据，从模型提供方价目表核对实际模型的价格，填写 `GENERATION_PRICING_JSON`。价目表中的费率以纳美元为单位，`input`、`cached`、`output`、`imageInput`、`imageOutput` 和 `audioInput` 按 token 计价，`second` 按秒计价。记录价目表来源和版本。百炼生图、转写按 CNY 记入账本。内容安全调用的金额待按阿里云账单核对。
2. 创建至少三类独立任务并保留任务 ID。使用文字生成短局收集游戏、使用参考图生成平台跳跃游戏，以及使用有声 MP4 并要求 AI 生成图片的游戏。通过私有预览验收成功产物。
3. 在试用范围内加入可恢复失败和重试样本。记录产生费用的失败任务，重试沿用原任务 ID。将所有符合口径的任务列入同一次汇总。
4. 在可访问相同 PostgreSQL 的终端运行 `pnpm --filter @supernova/worker measure:cost <人数> <每人每月成功次数> <任务 ID> [更多任务 ID]`。Compose 环境可在 Worker 容器内运行该命令。
5. 核对文字、视觉、转写和生图各有记录。与供应商用量记录核对超时或缺失费用。汇总报告的 `totalsByCurrency` 分别显示 USD 和 CNY 的已知支出及月度推算。确认统一预算时记录使用的汇率及日期。

月支出估算使用样本全部已知费用除以成功任务数，再乘预计月成功生成次数。样本费用包含最终失败和各次重试。存在待核对调用时，脚本输出的已知金额仅为下限。

## 模型与计价基线

- 公司 Responses 网关运行 `gpt-6.2-sol`。本轮按 OpenAI 标准短上下文费率估算，输入、缓存读取和输出每百万 token 分别为 USD 2、0.10 和 10。账本样本未提供缓存写入用量。公司网关实际结算规则待确认。[模型费率](https://developers.openai.com/api/docs/models/gpt-6.2-sol)
- 配置百炼后，`wan2.6-t2i` 按 CNY 0.20/张计价，`qwen3-asr-flash` 按 CNY 0.00022/秒计价。价格版本是 `dashscope-beijing-2026-12-15`，用量以每次响应为准。[百炼模型价格](https://help.aliyun.com/zh/model-studio/model-pricing)
- 默认生图模型为 `gpt-image-2.6-flare`。OpenAI 的停用记录显示原默认模型 `gpt-image-1-mini` 已于 2026 年 12 月 1 日停用。[停用记录](https://developers.openai.com/api/docs/deprecations) · [生图模型费率](https://developers.openai.com/api/docs/models/gpt-image-2.6-flare)
- Compose 可覆盖文字、视觉、生图和转写模型。单次测算固定模型与费率版本。若切换模型，重新采样并记录对应费率。[API 价格](https://developers.openai.com/api/docs/pricing)

## 当前样本

| 样本 | 任务 ID | 已知成本 |
| --- | --- | ---: |
| 纯文字收集 | `08f3db1e-5ef5-462f-bc32-4548f86b0674` | USD 0.008596 |
| 参考图平台跳跃 | `e0a65d3e-ac99-404e-8e45-8390d6ad0444` | USD 0.012918 |
| 收集任务的生图失败样本 | `30b003dd-e318-4017-a9ee-cdd4fd3306b2` | USD 0.010382 |
| 平台跳跃任务的生图失败样本 | `fc073224-8003-4714-9937-eab3857d31fa` | USD 0.017486 |
| 有声 MP4 转写失败样本 | `c85fed7b-4236-4d39-89c8-d64a67da3384` | USD 0.000000 已记录 |

五个样本均已结束。汇总包含两个成功任务、三个失败任务及其自动重试，已知总额为 USD 0.049382，另有十二笔待核对调用。按 20 人、每人每月 10 次成功生成估算，已知费用折算约 USD 4.94/月。该金额是当前样本的估算下限，月预算需补齐生图、转写和重试成功后的用量再确认。

OpenAI 审核可用。生图和转写 API 均返回 `429 credit_balance_exhausted`。公司网关的 Responses 生图工具返回 `403 permission_error`，提示当前权限组未启用。直连生图返回 `404 model_not_found`，转写路由返回 `404`。当前凭据可见的模型列表无生图或转写模型。取得可用权限和凭据后，重试有声任务并核对完整账本。

切换百炼和阿里云内容安全后，有声 MP4 样本 `fb0335b1-57bf-4bf8-a12d-f371a2919ac8` 完成转写、生图、私有预览和本地自动发布。任务记录三张图及两次三秒转写，共 CNY 0.60132，Sol 调用估算 USD 0.015316，另有八笔生成阶段审核调用的金额待核对。

## 限额

`GENERATION_DAILY_LIMIT` 管理账号每日提交数，`GENERATION_CONCURRENT_LIMIT` 管理账号在途任务数，`GENERATION_MODEL_CALL_LIMIT` 管理单次尝试的模型调用数。当前默认值分别是 10、2 和 120，可通过 Compose 环境覆盖。

使用临时 Compose 配置验收了三个限额。并发限额设为 1 时第二次提交返回 `429 concurrent_limit`。日限额设为 1 时再次提交返回 `429 daily_limit`。模型调用限额设为 1 时，已入队任务在第二次模型调用前以 `quota_exceeded` 结束。验收后恢复默认值。
