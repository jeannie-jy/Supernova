# 第 52 步 · 生成成本测量

当前状态为待真实模型实测。试用人数、每人每月成功生成次数及预算待确认。

## 采样

1. 配置试用环境的 `OPENAI_API_KEY`，从模型提供方价目表核对实际模型的价格，填写 `GENERATION_PRICING_JSON`。价目表中的费率以纳美元为单位，`input`、`cached`、`output`、`imageInput`、`imageOutput` 和 `audioInput` 按 token 计价，`second` 按秒计价。记录价目表来源和版本。
2. 创建至少三类独立任务并保留任务 ID。使用文字生成短局收集游戏、使用参考图生成平台跳跃游戏，以及使用有声 MP4 并要求 AI 生成图片的游戏。通过私有预览验收成功产物。
3. 在试用范围内加入可恢复失败和重试样本。记录产生费用的失败任务，重试沿用原任务 ID。将所有符合口径的任务列入同一次汇总。
4. 在可访问相同 PostgreSQL 的终端运行 `pnpm --filter @supernova/worker measure:cost <人数> <每人每月成功次数> <任务 ID> [更多任务 ID]`。Compose 环境可在 Worker 容器内运行该命令。
5. 核对文字、视觉、转写和生图各有记录。与供应商用量记录核对超时或缺失费用，补齐费率并记录差额。此时可以用试用规模计算建议月预算，再确认阈值。

月支出估算使用样本全部已知费用除以成功任务数，再乘预计月成功生成次数。样本费用包含最终失败和各次重试。存在待核对调用时，脚本输出的已知金额仅为下限。

## 模型与计价基线

- 默认生图模型为 `gpt-image-2.6-flare`。OpenAI 的停用记录显示原默认模型 `gpt-image-1-mini` 已于 2026 年 12 月 1 日停用。[停用记录](https://developers.openai.com/api/docs/deprecations) · [生图模型费率](https://developers.openai.com/api/docs/models/gpt-image-2.6-flare)
- Compose 可覆盖文字、视觉、生图和转写模型。单次测算固定模型与费率版本。若切换模型，重新采样并记录对应费率。[API 价格](https://developers.openai.com/api/docs/pricing)

## 限额

`GENERATION_DAILY_LIMIT` 管理账号每日提交数，`GENERATION_CONCURRENT_LIMIT` 管理账号在途任务数，`GENERATION_MODEL_CALL_LIMIT` 管理单次尝试的模型调用数。当前默认值分别是 10、2 和 120，可通过 Compose 环境覆盖。
