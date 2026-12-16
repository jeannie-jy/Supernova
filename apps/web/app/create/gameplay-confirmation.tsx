import { useEffect, useRef, useState, type RefObject } from "react";
import type { GameplaySpec } from "@supernova/shared";
import type { AnalysisStatus } from "./analysis-progress";
import styles from "./composer.module.css";

type Question = GameplaySpec["questions"][number];
type Answer = { option?: string; text?: string };

const blockedMessages: Record<string, string> = {
  custom_generation_unavailable: "这套规则需要自定义玩法。当前账号暂未开放此能力，你可以返回修改创意。",
  unsupported: "当前支持单人 2D 游戏。请返回创作页调整玩法。",
};

function ClarificationForm({ questions, attachmentNames, idea, ideaLimit, busy, onSubmit, onValidity }: {
  questions: Question[];
  attachmentNames: Map<string, string>;
  idea: string;
  ideaLimit: number;
  busy: boolean;
  onSubmit: (idea: string) => void;
  onValidity: (valid: boolean) => void;
}) {
  const [answers, setAnswers] = useState<Record<number, Answer>>({});
  const [baseIdea, setBaseIdea] = useState(idea);
  const [editingIdea, setEditingIdea] = useState(false);
  const replies = questions.map((_, index) => {
    const answer = answers[index];
    return [answer?.option, answer?.text?.trim()].filter(Boolean).join("。");
  });
  const updatedIdea = [
    baseIdea.trim(), "玩法补充（以我的回答为准）",
    ...questions.flatMap(({ text }, index) => replies[index] ? ["问题：" + text, "回答：" + replies[index]] : []),
  ].join("\n");
  const overLimit = updatedIdea.length > ideaLimit;
  const valid = Boolean(baseIdea.trim()) && replies.every(Boolean) && !overLimit;
  useEffect(() => {
    onValidity(valid);
    return () => onValidity(false);
  }, [valid, onValidity]);

  function update(index: number, patch: Answer) {
    setAnswers((current) => ({ ...current, [index]: { ...current[index], ...patch } }));
  }

  return (
    <form id="gameplay-answers" className={styles.confirmationCards} onSubmit={(event) => {
      event.preventDefault();
      if (valid && !busy) onSubmit(updatedIdea);
    }}>
      {questions.map(({ text, sources, options }, index) => {
        const answer = answers[index];
        return (
          <section key={index} className={styles.confirmationCard} aria-labelledby={"gameplay-question-" + index}>
            <h3 id={"gameplay-question-" + index}>{text}</h3>
            <ul className={styles.questionSources} aria-label="问题来源">
              {sources.map((source, sourceIndex) => (
                <li key={sourceIndex}>
                  <strong>{source.kind === "idea" ? "游戏创意" : attachmentNames.get(source.attachmentId) ?? "附件"}</strong>
                  {" · "}{source.detail}
                </li>
              ))}
            </ul>
            {options && <div className={styles.questionOptions} role="group" aria-label="快捷回答">
              {[...new Set(options)].map((option) => (
                <button key={option} type="button" aria-pressed={answer?.option === option} disabled={busy}
                  onClick={() => update(index, { option: answer?.option === option ? undefined : option })}>{option}</button>
              ))}
              <button type="button" disabled={busy} onClick={() => {
                update(index, { option: undefined });
                document.getElementById("gameplay-reply-" + index)?.focus();
              }}>自定义</button>
            </div>}
            <label className="field">
              <span id={"gameplay-reply-label-" + index}>{answer?.option ? "补充说明（选填）" : "你的回答"}</span>
              <textarea id={"gameplay-reply-" + index} rows={options ? 2 : 3} value={answer?.text ?? ""}
                aria-labelledby={`gameplay-question-${index} gameplay-reply-label-${index}`} disabled={busy}
                placeholder={answer?.option ? "补充适用条件或例外" : "说明你希望游戏如何运行"}
                onChange={(event) => update(index, { text: event.target.value })} />
            </label>
          </section>
        );
      })}
      {(overLimit || editingIdea) && <div className={styles.confirmationCard}>
        {overLimit && <p className="notice notice-error" role="status">创意和补充合计超过 {ideaLimit} 字。可精简原创意或回答，已填写的答案会保留。</p>}
        {!editingIdea ? <button type="button" onClick={() => setEditingIdea(true)}>精简原始创意</button> :
          <label className="field">原始创意
            <textarea rows={5} value={baseIdea} maxLength={ideaLimit} disabled={busy}
              onChange={(event) => setBaseIdea(event.target.value)} />
          </label>}
      </div>}
    </form>
  );
}

function RuleReview({ spec, previousSpec }: { spec: GameplaySpec; previousSpec?: GameplaySpec }) {
  const priorRules = new Map(previousSpec?.rules.map((rule) => [rule.id, rule]));
  const changedRules = previousSpec ? spec.rules.filter((rule) => {
    const prior = priorRules.get(rule.id);
    return !prior || JSON.stringify([prior.mechanic, prior.transition, prior.acceptance]) !==
      JSON.stringify([rule.mechanic, rule.transition, rule.acceptance]);
  }) : spec.rules;
  const endingChanged = !previousSpec || JSON.stringify(previousSpec.ending) !== JSON.stringify(spec.ending);
  const currentIds = new Set(spec.rules.map(({ id }) => id));
  const removedRules = previousSpec?.rules.filter(({ id }) => !currentIds.has(id)) ?? [];
  return (
    <div className={styles.confirmationCards}>
      <section className={styles.confirmationCard}>
        <h3>{previousSpec ? "本次更新的规则" : "玩法摘要"}</h3>
        <p>{spec.premise}</p>
        {(changedRules.length > 0 || removedRules.length > 0 || endingChanged) && <ul className={styles.specList}>
          {changedRules.slice(0, 4).map(({ id, transition }) => <li key={id}>{transition.trigger} → {transition.to}</li>)}
          {changedRules.length > 4 && <li>其余 {changedRules.length - 4} 条见完整规格。</li>}
          {removedRules.map(({ id, transition }) => <li key={id}>已移除 · {transition.trigger} → {transition.to}</li>)}
          {endingChanged && <li>{spec.ending.acceptance.expected}</li>}
        </ul>}
        {previousSpec && !changedRules.length && !removedRules.length && !endingChanged &&
          <p className="meta">核心规则和结束条件沿用上一版，请核对完整规格。</p>}
      </section>
      <details className={styles.confirmationCard}>
        <summary>查看完整规格</summary>
        <div className={styles.specDetails}>
          <h3>初始状态</h3>
          <p>{spec.initialState}</p>
          <h3>操作</h3>
          <ul className={styles.specList}>
            {spec.controls.map(({ action, input, description }, index) => <li key={index}>
              <kbd>{input}</kbd> · {description || action}
            </li>)}
          </ul>
          <h3>规则和验收</h3>
          <ul className={styles.specList}>
            {spec.rules.map(({ id, transition, acceptance }) => <li key={id}>
              <strong>{transition.trigger} → {transition.to}</strong>
              <div>触发前 · {transition.from}</div>
              <div>验收 · {acceptance.setup} → {acceptance.action} → {acceptance.expected}</div>
            </li>)}
          </ul>
          <h3>结束和重开</h3>
          <p>{spec.ending.mode === "endless" ? "无尽玩法" : "有通关条件"} · {spec.ending.acceptance.expected}</p>
          <p>{spec.ending.restart}</p>
          {spec.materials.length > 0 && <>
            <h3>素材用途</h3>
            <ul className={styles.specList}>{spec.materials.map(({ purpose }, index) => <li key={index}>{purpose}</li>)}</ul>
          </>}
          {spec.preferences.visualNotes && <><h3>画面偏好</h3><p>{spec.preferences.visualNotes}</p></>}
        </div>
      </details>
    </div>
  );
}

export function GameplayConfirmation({
  dialog, analysisId, spec, previousSpec, blocked, status, busy, canSubmit, message, rejectionReason, attachmentNames,
  idea, ideaLimit, onAnswer, onConfirm, onRetry,
}: {
  dialog: RefObject<HTMLDialogElement | null>;
  analysisId?: string; spec?: GameplaySpec; previousSpec?: GameplaySpec; blocked?: string; status?: AnalysisStatus;
  busy: boolean; canSubmit: boolean; message: string; rejectionReason?: string | null; attachmentNames: Map<string, string>;
  idea: string; ideaLimit: number; onAnswer: (idea: string) => void; onConfirm: () => void; onRetry: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [answersValid, setAnswersValid] = useState(false);
  const questions = spec?.questions ?? [];
  const needsAnswers = status === "ready" && questions.length > 0;
  const blockedMessage = blocked && blocked !== "needs_clarification" ? blockedMessages[blocked] : undefined;
  useEffect(() => {
    if (dialog.current?.open) {
      heading.current?.focus({ preventScroll: true });
      if (body.current) body.current.scrollTop = 0;
    }
  }, [analysisId, dialog, status]);
  return (
    <dialog ref={dialog} id="gameplay-confirmation" className={styles.confirmation}
      aria-labelledby="gameplay-confirmation-title" aria-describedby="gameplay-confirmation-description">
      <div className={styles.confirmationLayout}>
        <header className={styles.confirmationHeader}>
          <div>
            <h2 id="gameplay-confirmation-title" ref={heading} tabIndex={-1}>确认玩法规格</h2>
            <p className="meta" id="gameplay-confirmation-description">
              {needsAnswers ? "《" + spec?.title + "》还有 " + questions.length + " 条规则需要你补充。" :
                spec ? "《" + spec.title + "》" : "补充的规则将与当前创意和附件一起分析。"}
            </p>
          </div>
          <button type="button" className={styles.confirmationClose} aria-label="关闭玩法确认" onClick={() => dialog.current?.close()}>×</button>
        </header>
        <div ref={body} className={styles.confirmationBody}>
          {message && <p className="notice notice-error" role="alert">{message}</p>}
          {needsAnswers && <ClarificationForm key={analysisId} questions={questions} attachmentNames={attachmentNames}
            idea={idea} ideaLimit={ideaLimit} busy={busy} onSubmit={onAnswer} onValidity={setAnswersValid} />}
          {status === "ready" && spec && !needsAnswers && <>
            {blockedMessage && <p className="notice" role="status">{blockedMessage}</p>}
            <RuleReview spec={spec} previousSpec={previousSpec} />
          </>}
          {(!status || status === "pending") && <p className="notice" role="status">正在重新分析玩法，可在右侧查看进度。</p>}
          {status === "needs_review" && <p className="notice" role="status">等待人工审核，审核通过后会继续分析。</p>}
          {status === "rejected" && <p className="notice notice-error" role="status">{rejectionReason ?? "内容审核未通过。请返回修改创意或附件。"}</p>}
          {status === "failed" && <p className="notice notice-error" role="status">玩法分析暂时失败，可以用当前输入重新分析。</p>}
        </div>
        <footer className={styles.confirmationFooter}>
          <button type="button" onClick={() => dialog.current?.close()}>{blockedMessage || status === "rejected" ? "返回创作页" : "稍后处理"}</button>
          {needsAnswers && <button className="btn-primary" type="submit" form="gameplay-answers" disabled={busy || !answersValid}>
            {busy ? "提交中…" : "提交回答并更新规格"}
          </button>}
          {canSubmit && <button className="btn-primary" type="button" onClick={onConfirm} disabled={busy}>
            {busy ? "提交中…" : "确认并生成游戏"}
          </button>}
          {status === "failed" && <button className="btn-primary" type="button" onClick={onRetry} disabled={busy}>重新分析</button>}
        </footer>
      </div>
    </dialog>
  );
}
