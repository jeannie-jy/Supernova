"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { generationErrors, generationEventLabels, generationStages, generationStatusLabels } from "@supernova/shared";

type PollResult = {
  attempt: {
    id: string; number: number; status: keyof typeof generationStatusLabels; stage: keyof typeof generationStages | null;
    failureCode: keyof typeof generationErrors | null; gameId: string; versionId: string | null;
    inputReview: "allowed" | "rejected" | "needs_review" | null;
  };
  events: {
    seq: number; stage: keyof typeof generationStages; kind: keyof typeof generationEventLabels;
    failureCode: keyof typeof generationErrors | null; createdAt: string;
  }[];
  after: number;
  hasMore: boolean;
};

export function TaskProgress({ taskId }: { taskId: string }) {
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
      if (!response.ok) throw new Error("Retry failed");
    } catch {
      setRetrying(undefined);
      setRetryError("暂时无法重试，请稍后再试。");
    }
  }
  return (
    <section aria-labelledby="progress-heading">
      <h3 id="progress-heading">生成进度</h3>
      {error && <p role="alert">{error}</p>}
      {!attempt && !error && <p role="status">正在读取任务…</p>}
      {attempt && (
        <>
          <p role="status">第 {attempt.number} 次尝试 · {
            attempt.inputReview === "needs_review" && attempt.status === "running" ? "等待人工审核" : generationStatusLabels[attempt.status]
          }
            {attempt.stage && <> · {generationStages[attempt.stage]}</>}
          </p>
          {attempt.status === "failed" && <p>{generationErrors[attempt.failureCode ?? "internal_error"]}</p>}
          {attempt.status === "failed" && (attempt.failureCode === "temporarily_unavailable" || attempt.failureCode === "internal_error") && (
            <button type="button" disabled={retrying === attempt.id} onClick={retry}>{retrying === attempt.id ? "已申请重试…" : "重试生成"}</button>
          )}
          {retryError && <p role="alert">{retryError}</p>}
          {attempt.versionId && <Link href={`/preview/${attempt.gameId}/${attempt.versionId}`}>预览版本</Link>}
          {progress.events.length > 0 && (
            <ol aria-label="执行日志">
              {progress.events.map(({ seq, stage, kind, failureCode, createdAt }) => (
                <li key={seq}>
                  <time dateTime={createdAt}>{new Date(createdAt).toLocaleTimeString()}</time>
                  {" · "}{generationStages[stage]} · {generationEventLabels[kind]}
                  {failureCode && <> · {generationErrors[failureCode]}</>}
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </section>
  );
}
