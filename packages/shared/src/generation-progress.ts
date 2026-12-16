export const generationStages = {
  queued: "等待执行",
  review_input: "审核输入",
  understand_assets: "理解素材",
  plan_game: "策划游戏",
  generate_game: "生成游戏",
  generate_images: "生成图片",
  build_game: "构建游戏",
  test_game: "试玩验证",
  register_version: "登记版本",
} as const;

export const generationEventLabels = {
  started: "开始",
  completed: "完成",
  repairing: "准备修复",
  failed: "失败",
} as const;

export const generationErrors = {
  invalid_input: "素材或创意无法处理，请检查输入。",
  content_rejected: "输入未通过内容审核，请修改后提交。",
  quota_exceeded: "任务达到资源上限，请缩小创作范围。",
  temporarily_unavailable: "生成服务暂时不可用，请稍后重试。",
  invalid_artifact: "游戏未通过试玩验证。",
  invalid_test_cases: "试玩用例未通过校验，可重试生成任务。",
  invalid_game_rules: "生成结果未通过规则校验，请调整创意后重新生成。",
  invalid_generated_image: "图片生成结果无法使用，请重试生成。",
  image_review_failed: "生成的图片未通过自动审核，请修改图片描述。",
  unsupported_game: "该创意超出当前支持的玩法范围。可以改成单人 2D 收集、限时生存或平台跳跃后重新生成。",
  unsupported_custom_game: "自定义玩法支持桌面单人 2D 游戏，请查看策划建议后调整创意。",
  invalid_custom_plan: "玩法规格缺少必要信息，请补充操作、胜负条件或素材用途后重新生成。",
  internal_error: "生成任务执行失败。",
} as const;

export type GenerationStage = keyof typeof generationStages;
export type GenerationEventKind = keyof typeof generationEventLabels;
export type GenerationErrorCode = keyof typeof generationErrors;
export const generationStatusLabels = {
  pending: "等待执行", running: "生成中", succeeded: "生成成功", failed: "生成失败",
} as const;
