import styles from "./composer.module.css";

export type AnalysisStatus = "pending" | "needs_review" | "rejected" | "ready" | "failed";
export type AnalysisStage = "queued" | "review" | "attachments" | "rules";
type Checkpoint = "review" | "attachments" | "rules" | "confirm";
type State = "done" | "active" | "waiting" | "error";

const checkpoints: [Checkpoint, string][] = [
  ["review", "内容审核"], ["attachments", "读取附件"],
  ["rules", "提取玩法规则"], ["confirm", "确认玩法规格"],
];

export function AnalysisProgress({ status, stage, reviewPassed, rejectionReason, confirming, confirmed, blocked, questionCount, loading, onOpen }: {
  status?: AnalysisStatus; stage?: AnalysisStage | null; reviewPassed?: boolean; rejectionReason?: string | null;
  confirming: boolean; confirmed: boolean; blocked: boolean; questionCount: number; loading: boolean;
  onOpen?: () => void;
}) {
  const activeStep = status === "pending" ? stage : undefined;
  const ready = status === "ready" || confirmed;
  const reviewComplete = ready || reviewPassed || activeStep === "attachments" || activeStep === "rules";
  const activeDescription = {
    review: "正在审核创意和附件内容。",
    attachments: "正在理解文档、图片和视频素材。",
    rules: "正在整理操作、核心机制与结束条件。",
    confirm: "查看并确认玩法规格。",
  };
  const steps = checkpoints.map(([id, label]) => {
    let state: State = "waiting";
    let text = "等待中";
    let description: string | undefined;
    if ((id === "review" && reviewComplete) ||
        (id === "attachments" && (ready || activeStep === "rules")) ||
        (id === "rules" && ready) || (id === "confirm" && confirmed)) {
      state = "done";
      text = id === "review" ? "已通过" : "已完成";
    } else if (id === "review" && status === "rejected") {
      state = "error";
      text = "未通过";
      description = rejectionReason ?? "修改创意或附件后可再次分析。";
    } else if (id === "review" && status === "needs_review") {
      state = "active";
      text = "等待人工审核";
      description = "审核通过后会继续分析。";
    } else if (id === activeStep || (id === "confirm" && ready)) {
      state = "active";
      text = id === "confirm" ? blocked ? "需要处理" : confirming ? "提交中" : "待确认" : "进行中";
      description = id === "confirm" && blocked
        ? questionCount ? `有 ${questionCount} 条规则待补充` : "查看原因和可执行的操作。"
        : activeDescription[id];
    } else if (id === "confirm" && status === "pending") {
      text = "等待分析完成";
    }
    return { id, label, state, text, description };
  });

  return (
    <section aria-labelledby="analysis-progress-heading">
      <div className={styles.progressGroup}>
        <h3 id="analysis-progress-heading">玩法分析</h3>
        <span className="meta">生成前</span>
      </div>
      <ol className={styles.analysisSteps} aria-label="玩法分析步骤" aria-live="polite">
        {steps.map(({ id, label, state, text, description }) => (
          <li key={id} className={styles.analysisStep} data-state={state} aria-current={state === "active" ? "step" : undefined}>
            <span className={styles.analysisDot} aria-hidden="true">{state === "done" ? "✓" : state === "error" ? "!" : ""}</span>
            <div className={styles.analysisStepCopy}>
              <strong>{label}</strong>
              {description && <span className="meta">{description}</span>}
            </div>
            {id === "confirm" && state === "active" && onOpen ? (
              <button type="button" className={styles.analysisOpen} aria-haspopup="dialog" aria-controls="gameplay-confirmation"
                disabled={confirming} onClick={onOpen}>{blocked ? "需要处理" : "查看并确认"} <span aria-hidden="true">›</span></button>
            ) : <span className={styles.analysisStepState}>{text}</span>}
          </li>
        ))}
      </ol>
      {(loading || activeStep === "queued") && <p className="meta" role="status">{loading ? "正在读取玩法分析…" : "分析已排队。"}</p>}
      {status === "failed" && <p className="notice notice-error" role="status">玩法分析暂时失败，可以重新分析。</p>}
    </section>
  );
}
