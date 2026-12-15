"use client";

import Link from "next/link";
import { VersionCover } from "../../src/ui/version-cover";
import styles from "./composer.module.css";
import { useEffect, useState } from "react";
import { generationErrors, generationEventLabels, generationStages, generationStatusLabels } from "@supernova/shared";

type PollResult = {
  attempt: {
    id: string; number: number; status: keyof typeof generationStatusLabels; stage: keyof typeof generationStages | null;
    failureCode: keyof typeof generationErrors | null; gameId: string; versionId: string | null;
    inputReview: "allowed" | "rejected" | "needs_review" | null;
    title: string | null; versionNumber: number | null;
    planSummary?: {
      title: string; premise: string; unsupportedReason: string | null;
      winCondition: string | null; loseCondition: string | null;
    } | null;
  };
  events: {
    seq: number; stage: keyof typeof generationStages; kind: keyof typeof generationEventLabels;
    failureCode: keyof typeof generationErrors | null; createdAt: string;
  }[];
  after: number;
  hasMore: boolean;
};

export function TaskProgress({ taskId, onEdit }: { taskId: string; onEdit: () => void }) {
  const [progress, setProgress] = useState<PollResult>();
  const [error, setError] = useState("");
  const [retrying, setRetrying] = useState<string>();
  const [retryError, setRetryError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    let timeout: ReturnType<typeof setTimeout>;
    let cursor = "";
    async function poll() {
      let intervalMs = 2_000;
      try {
        const response = await fetch(`/api/generation-tasks/${taskId}${cursor}`, { signal: controller.signal, cache: "no-store" });
        if (response.status === 404 || response.status === 401) {
          if (!controller.signal.aborted) setError("任务暂不可用。");
          return;
        }
        if (!response.ok) throw new Error("Progress unavailable");
        const result: PollResult = await response.json();
        if (controller.signal.aborted) return;
        cursor = `?attempt=${result.attempt.id}&after=${result.after}`;
        setProgress((previous) => ({
          ...result,
          events: previous?.attempt.id === result.attempt.id ? [...previous.events, ...result.events] : result.events,
        }));
        setError("");
        if (result.hasMore) intervalMs = 0;
        else if (result.attempt.status === "succeeded" || result.attempt.status === "failed") intervalMs = 5_000;
      } catch {
        if (!controller.signal.aborted) setError("暂时无法读取进度，正在重试。");
      }
      if (!controller.signal.aborted) timeout = setTimeout(poll, intervalMs);
    }
    void poll();
    return () => { controller.abort(); clearTimeout(timeout); };
  }, [taskId]);

  const attempt = progress?.attempt;
  async function retry() {
    setRetrying(attempt?.id);
    setRetryError("");
    try {
      const response = await fetch(`/api/generation-tasks/${taskId}/retry`, { method: "POST" });
      if (response.status === 403 && (await response.json().catch(() => null))?.error === "custom_generation_unavailable") {
        setRetrying(undefined);
        setRetryError("当前账号暂不可重试自定义玩法。");
        return;
      }
      if (!response.ok) throw new Error("Retry failed");
    } catch {
      setRetrying(undefined);
      setRetryError("暂时无法重试，请稍后再试。");
    }
  }
  return (
    <section aria-labelledby="progress-heading" className="panel stack">
      <h2 id="progress-heading">生成进度</h2>
      {error && <p className="notice notice-error" role="alert">{error}</p>}
      {!attempt && !error && <p role="status">正在读取任务…</p>}
      {attempt && (
        <>
          <p className="notice" role="status">第 {attempt.number} 次尝试 · {
            attempt.inputReview === "needs_review" && attempt.status === "running" ? "等待人工审核" : generationStatusLabels[attempt.status]
          }
            {attempt.stage && <> · {generationStages[attempt.stage]}</>}
          </p>
          {attempt.planSummary && <div className="stack">
            <h3>{attempt.planSummary.title}</h3>
            <p>{attempt.planSummary.unsupportedReason ?? attempt.planSummary.premise}</p>
            {attempt.planSummary.winCondition && <p>胜利条件 · {attempt.planSummary.winCondition}</p>}
            {attempt.planSummary.loseCondition && <p>失败条件 · {attempt.planSummary.loseCondition}</p>}
          </div>}
          {attempt.status === "failed" && <p className="notice notice-error">{generationErrors[attempt.failureCode ?? "internal_error"]}</p>}
          <div className="actions">
          {attempt.status === "failed" && (attempt.failureCode === "temporarily_unavailable" || attempt.failureCode === "internal_error") && (
            <button className="btn-primary" type="button" disabled={retrying === attempt.id} onClick={retry}>{retrying === attempt.id ? "已申请重试…" : "重试生成"}</button>
          )}
          {attempt.status === "failed" && <button type="button" onClick={onEdit}>编辑创意</button>}
          </div>
          {retryError && <p className="notice notice-error" role="alert">{retryError}</p>}
          {attempt.versionId && <div className="stack">
            <VersionCover className={styles.resultCover} src={`/api/games/${attempt.gameId}/versions/${attempt.versionId}/cover`} />
            <div><h3>{attempt.title ?? "游戏已生成"}</h3><p className="meta">版本 {attempt.versionNumber} · 试玩验证通过</p></div>
            <div className={styles.resultActions}>
            <Link className="btn btn-primary" href={`/preview/${attempt.gameId}/${attempt.versionId}`}>试玩预览</Link>
            <Link className="btn" href={`/my-games/${attempt.gameId}/publish/${attempt.versionId}`}>发布</Link>
            <Link className="btn" href={`/create?game=${attempt.gameId}&version=${attempt.versionId}`}>再次编辑或重新生成</Link>
            </div>
          </div>}
          {progress.events.length > 0 && (
            <details open={attempt.status !== "succeeded"}><summary>执行日志</summary>
            <ol className={styles.timeline} aria-label="执行日志">
              {progress.events.map(({ seq, stage, kind, failureCode, createdAt }) => (
                <li key={seq}>
                  <strong>{generationStages[stage]} · {generationEventLabels[kind]}</strong>
                  <div className="meta"><time dateTime={createdAt}>{new Date(createdAt).toLocaleTimeString()}</time>
                    {failureCode && <> · {generationErrors[failureCode]}</>}
                  </div>
                </li>
              ))}
            </ol></details>
          )}
          <Link className="meta" href={`/my-games?task=${taskId}`}>查看任务详情 →</Link>
        </>
      )}
    </section>
  );
}
