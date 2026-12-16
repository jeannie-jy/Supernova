"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { attachmentFormat, attachmentFormats, type GameplaySpec, type GenerationMode } from "@supernova/shared";
import styles from "./composer.module.css";
import { TaskProgress } from "./task-progress";
import { AnalysisProgress, type AnalysisStage, type AnalysisStatus } from "./analysis-progress";
import { GameplayConfirmation } from "./gameplay-confirmation";

const maxAttachments = 5;
const ideaLimit = 4000;
const errors: Record<string, string> = {
  file_too_large: "文件超过大小上限。",
  unsupported_format: "不支持该文件格式。",
  format_mismatch: "文件内容与扩展名不符。请移除后选择正确文件。",
  upload_expired: "上传已过期。请移除后重新添加。",
  concurrent_limit: "已有任务在等待或运行，请等其中一项结束后再提交。",
  invalid_attachments: "部分附件暂不可用，请移除后重新上传。",
  invalid_input: "请检查创意和附件用途。",
  custom_generation_unavailable: "当前账号暂不可提交自定义玩法。",
  analysis_required: "创意或附件已变更，请重新分析玩法。",
  analysis_limit: "已达到玩法分析限额。等正在分析的草稿结束后再试，或稍后返回。",
};
const accept = Object.keys(attachmentFormats).map((key) => "." + key).join(",");

type UploadRegistration = { id: string; url: string; headers: Record<string, string> };
type Attachment = {
  file?: File;
  name: string;
  attachmentId?: string;
  key: string;
  purpose: string;
  status: "uploading" | "ready" | "error";
  error?: string;
  registration?: UploadRegistration;
  transferred?: boolean;
};

function fileIdentity(file: File) {
  return JSON.stringify([file.name, file.size, file.lastModified]);
}

type Draft = { idea: string; mode?: GenerationMode; attachments: { id: string; name?: string; purpose: string }[] };
type Analysis = {
  id: string; status: AnalysisStatus; stage?: AnalysisStage | null; reviewPassed?: boolean;
  input: Draft; targetGameId: string | null; taskId: string | null;
  spec?: GameplaySpec; blocked?: string;
  rejectionReason?: string | null;
};

function draftAttachments(draft?: Draft): Attachment[] {
  return draft?.attachments.map(({ id, name, purpose }) => ({
    key: id, name: name ?? "附件暂不可用", purpose, attachmentId: id,
    status: name ? "ready" : "error", error: name ? undefined : "请移除此附件或重新上传。",
  })) ?? [];
}

export function CreateComposer({ limits, initialTaskId, editing, storageScope, draftId }: {
  limits: { daily: number; concurrent: number }; initialTaskId?: string;
  storageScope: string;
  draftId?: string;
  editing?: { game: string; version?: string; draft: Draft; originalDraft?: Draft };
}) {
  const [idea, setIdea] = useState(editing?.draft.idea ?? "");
  const [attachments, setAttachments] = useState<Attachment[]>(() => draftAttachments(editing?.draft));
  const [selectionError, setSelectionError] = useState("");
  const controllers = useRef(new Map<string, AbortController>());
  const submission = useRef<{ input: string; key: string } | undefined>(undefined);
  const [submitting, setSubmitting] = useState(false);
  const [submissionMessage, setSubmissionMessage] = useState("");
  const [taskId, setTaskId] = useState(initialTaskId);
  const [currentGame, setCurrentGame] = useState(editing?.game);
  const [lastSubmitted, setLastSubmitted] = useState<string>();
  const [analysisId, setAnalysisId] = useState<string>();
  const [analysis, setAnalysis] = useState<Analysis>();
  const [restoring, setRestoring] = useState(true);
  const [previousSpec, setPreviousSpec] = useState<GameplaySpec>();
  const confirmation = useRef<HTMLDialogElement>(null);
  const progressHeading = useRef<HTMLHeadingElement>(null);
  const storageKey = ["create-analysis", storageScope, editing?.game, editing?.version, editing ? initialTaskId : undefined,
    ...(draftId ? [draftId] : [])].join(":");

  const input = { idea: idea.trim(), attachments: attachments.map((item) => ({
    id: item.attachmentId ?? item.registration?.id, purpose: item.purpose.trim(),
  })) };
  const inputKey = JSON.stringify({ ...input, targetGameId: currentGame ?? null });
  const hasInput = Boolean(idea.trim()) && attachments.every((item) => item.status === "ready");
  const versionEndpoint = editing?.version && `/api/games/${editing.game}/versions/${editing.version}/generation`;
  const activeAnalysis = analysis?.id === analysisId && analysis &&
    JSON.stringify({
      idea: analysis.input.idea, attachments: analysis.input.attachments.map(({ id, purpose }) => ({ id, purpose })),
      targetGameId: analysis.targetGameId,
    }) === inputKey ? analysis : undefined;
  const canSubmit = activeAnalysis?.status === "ready" && Boolean(activeAnalysis.spec) &&
    !activeAnalysis.spec?.questions.length && !activeAnalysis.blocked && !activeAnalysis.taskId;
  const confirmed = Boolean(taskId && (analysis?.taskId === taskId || lastSubmitted === inputKey));
  const checkingAnalysis = Boolean(analysisId && !activeAnalysis && !confirmed);
  const analyzing = checkingAnalysis || activeAnalysis?.status === "pending";
  const visibleTaskId = !analysisId || confirmed ? taskId : undefined;
  const progressLabel = confirmed ? "已提交" :
    activeAnalysis?.status === "needs_review" ? "待人工审核" :
    activeAnalysis?.status === "rejected" ? "审核未通过" :
    activeAnalysis?.status === "failed" ? "分析失败" :
    activeAnalysis?.status === "ready" ? activeAnalysis.blocked ? "需要处理" : "待确认" :
    analyzing ? "分析中" : undefined;

  useEffect(() => {
    const controller = new AbortController();
    const id = sessionStorage.getItem(storageKey);
    if (!id) {
      setRestoring(false);
      return;
    }
    async function restore() {
      try {
        const response = await fetch(`/api/gameplay-analyses?id=${encodeURIComponent(id!)}`, { signal: controller.signal });
        if (!response.ok) return;
        const result: Analysis = await response.json();
        if (controller.signal.aborted) return;
        setIdea(result.input.idea);
        setAttachments(draftAttachments(result.input));
        setCurrentGame(result.targetGameId ?? undefined);
        setAnalysisId(result.id);
        setAnalysis(result);
        if (result.taskId) setTaskId(result.taskId);
      } catch {
        // Draft inputs from the page are available if the analysis cannot be restored.
      } finally {
        if (!controller.signal.aborted) setRestoring(false);
      }
    }
    void restore();
    return () => controller.abort();
  }, [storageKey]);

  useEffect(() => {
    if (!analysisId || restoring) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const response = await fetch(`/api/gameplay-analyses?id=${encodeURIComponent(analysisId!)}`, { signal: controller.signal });
        if (!response.ok) throw new Error("Analysis unavailable.");
        const result: Analysis = await response.json();
        if (controller.signal.aborted) return;
        setAnalysis(result);
        setSubmissionMessage((message) => message === "暂时无法读取玩法分析，正在重试。" ? "" : message);
        if (result.status !== "pending" && result.status !== "needs_review") return;
      } catch {
        if (controller.signal.aborted) return;
        setSubmissionMessage("暂时无法读取玩法分析，正在重试。");
      }
      timer = setTimeout(poll, 2_000);
    }
    void poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [analysisId, restoring]);

  function invalidateAnalysis() {
    setPreviousSpec(undefined);
    setAnalysisId(undefined);
    setAnalysis(undefined);
    setLastSubmitted(undefined);
    sessionStorage.removeItem(storageKey);
  }

  async function analyze(updatedIdea?: string) {
    if (submitting || !hasInput) return;
    setSubmitting(true);
    setSubmissionMessage("");
    try {
      const response = await fetch("/api/gameplay-analyses", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: updatedIdea === undefined ? inputKey :
          JSON.stringify({ ...input, idea: updatedIdea, targetGameId: currentGame ?? null }),
      });
      const result = await response.json();
      if (!response.ok) {
        setSubmissionMessage(errors[result.error] ?? "暂时无法分析玩法，请重试。");
        return;
      }
      if (updatedIdea !== undefined) {
        setPreviousSpec(activeAnalysis?.spec);
        setIdea(updatedIdea);
      }
      setAnalysisId(result.id);
      sessionStorage.setItem(storageKey, result.id);
    } catch {
      setSubmissionMessage("暂时无法分析玩法，请重试。");
    } finally {
      setSubmitting(false);
    }
  }

  async function submit(action: "generate" | "save") {
    if (submitting || !hasInput || (action === "generate" && (!canSubmit || lastSubmitted === inputKey))) return;
    const serialized = JSON.stringify([action, inputKey, analysisId]);
    if (submission.current?.input !== serialized) {
      submission.current = { input: serialized, key: crypto.randomUUID() };
    }
    setSubmitting(true);
    setSubmissionMessage("");
    try {
      const endpoint = action === "generate" ?
        (currentGame ? `/api/games/${currentGame}/generation-tasks` : "/api/generation-tasks") : versionEndpoint!;
      const payload = action === "save" ? { action, draft: input } :
        { ...input, analysisId, idempotencyKey: submission.current.key };
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (!response.ok) {
        if (result.error === "daily_limit" && result.retryAt) {
          setSubmissionMessage(`已达每日生成上限。可在 ${new Date(result.retryAt).toLocaleString()} 后继续。`);
        } else {
          setSubmissionMessage(errors[result.error] ?? "提交失败，请重试。");
        }
        return;
      }
      if (action === "save") {
        setSubmissionMessage("草稿已保存。");
        return;
      }
      submission.current = undefined;
      setCurrentGame(result.gameId);
      setLastSubmitted(JSON.stringify({ ...input, targetGameId: result.gameId }));
      setTaskId(result.taskId);
      setSubmissionMessage("任务已加入生成队列。");
      confirmation.current?.close();
      progressHeading.current?.focus({ preventScroll: true });
    } catch {
      setSubmissionMessage("提交失败，请重试。");
    } finally {
      setSubmitting(false);
    }
  }

  function patch(key: string, update: Partial<Attachment>) {
    setAttachments((items) => items.map((item) => item.key === key ? { ...item, ...update } : item));
  }

  async function upload(item: Attachment) {
    if (!item.file || controllers.current.has(item.key)) return;
    const controller = new AbortController();
    controllers.current.set(item.key, controller);
    const { signal } = controller;
    patch(item.key, { status: "uploading", error: undefined });
    try {
      let registration = item.registration;
      if (!registration) {
        const digest = await crypto.subtle.digest("SHA-256", await item.file.arrayBuffer());
        const sha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
        const response = await fetch("/api/uploads", {
          method: "POST", signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ filename: item.file.name, bytes: item.file.size, sha256 }),
        });
        if (!response.ok) throw new Error((await response.json()).error);
        registration = await response.json() as UploadRegistration;
        patch(item.key, { registration });
      }
      if (!item.transferred) {
        const response = await fetch(registration.url, {
          method: "PUT", signal, headers: registration.headers, body: item.file,
        });
        if (response.status === 403) throw new Error("upload_expired");
        if (!response.ok) throw new Error("upload_failed");
        patch(item.key, { transferred: true });
      }

      const response = await fetch(`/api/uploads/${registration.id}/complete`, { method: "POST", signal });
      const result = await response.json();
      if (!response.ok || result.status !== "ready") throw new Error(result.reason);
      patch(item.key, { status: "ready" });
    } catch (error) {
      if (!signal.aborted) {
        const reason = error instanceof Error ? error.message : "";
        patch(item.key, { status: "error", error: errors[reason] ?? "上传失败，请重试。" });
      }
    } finally {
      controllers.current.delete(item.key);
    }
  }

  function addFiles(event: ChangeEvent<HTMLInputElement>) {
    const additions: Attachment[] = [];
    const selected = new Set(attachments.flatMap((item) => item.file ? [fileIdentity(item.file)] : []));
    const problems = new Set<string>();
    for (const file of Array.from(event.target.files ?? [])) {
      const identity = fileIdentity(file);
      if (selected.has(identity)) continue;
      if (attachments.length + additions.length >= maxAttachments) {
        problems.add(`最多可添加 ${maxAttachments} 个附件。`);
        break;
      }
      const format = attachmentFormat(file.name);
      if (!format || file.size === 0 || file.size > format.maxBytes) {
        problems.add(`${file.name}：${!format ? errors.unsupported_format : file.size === 0 ? "文件为空。" : errors.file_too_large}`);
        continue;
      }
      selected.add(identity);
      additions.push({ file, name: file.name, key: crypto.randomUUID(), purpose: "", status: "uploading" });
    }
    setSelectionError(Array.from(problems).join(" "));
    if (additions.length) invalidateAnalysis();
    setAttachments((items) => [...items, ...additions]);
    additions.forEach((item) => void upload(item));
    event.target.value = "";
  }

  function remove(key: string) {
    invalidateAnalysis();
    controllers.current.get(key)?.abort();
    setAttachments((items) => items.filter((item) => item.key !== key));
  }

  function restoreOriginal() {
    if (!editing?.originalDraft) return;
    for (const controller of controllers.current.values()) controller.abort();
    invalidateAnalysis();
    setIdea(editing.originalDraft.idea);
    setAttachments(draftAttachments(editing.originalDraft));
    setSubmissionMessage("已恢复版本原输入，可以分析玩法后生成。");
  }

  return (
    <div className={`split ${styles.composerLayout}`}>
    <section aria-labelledby="create-composer-title" className="panel stack">
      <h2 id="create-composer-title">游戏创意</h2>
      <label className="field"><span className="sr-only">游戏创意</span>
        <textarea id="game-idea" aria-describedby="game-idea-hint" value={idea} maxLength={ideaLimit} disabled={submitting || restoring}
          onChange={(event) => { invalidateAnalysis(); setIdea(event.target.value); }}
          rows={5} placeholder="例如：在冰洞里跳过两个缺口，击败守卫，拾取星核并抵达出口。" />
      </label>
      <p id="game-idea-hint" className="meta">默认使用像素风。</p>
      <p className="meta">{idea.length} / {ideaLimit} 字</p>
      <h3>附件</h3>
      {selectionError && <p className="notice notice-error" role="alert">{selectionError}</p>}
      {attachments.length > 0 && (
        <ul className={styles.attachments} aria-label="当前消息的附件">
          {attachments.map((item) => (
            <li key={item.key}>
              <div className={styles.attachmentHeading}>
              <span className={styles.fileFormat} aria-hidden="true">{item.name.split(".").at(-1)?.toUpperCase().slice(0, 4) || "文件"}</span>
              <strong>{item.name}</strong>
              <p className={`badge ${item.status === "ready" ? "badge-success" : item.status === "error" ? "badge-danger" : ""}`} role="status">{item.status === "ready" ? "已上传" : item.status === "uploading" ? "上传中…" : item.error}</p></div>
              <label className="field">附件用途
                <input value={item.purpose} maxLength={250} disabled={submitting || restoring}
                  onChange={(event) => { invalidateAnalysis(); patch(item.key, { purpose: event.target.value }); }} />
              </label>
              <div className="actions">{item.status === "error" && item.file && <button type="button" onClick={() => void upload(item)}>重试</button>}
              <button type="button" disabled={submitting || restoring} onClick={() => remove(item.key)}>移除</button></div>
            </li>
          ))}
        </ul>
      )}
      <label className="field">添加附件
        <input aria-describedby="attachment-limits" type="file" accept={accept} multiple disabled={submitting || restoring} onChange={addFiles} />
      </label>
      <p className="meta" id="attachment-limits">最多 {maxAttachments} 个附件。TXT、MD、PDF、PNG、JPEG、WebP 最大 10 MiB，MP4 最大 30 MiB。</p>
      <p className="meta">每日最多提交 {limits.daily} 次，可同时排队或执行 {limits.concurrent} 项。</p>
      <div className={`actions ${styles.composerActions}`}>
      <button className="btn-primary" type="button" onClick={() => void analyze()} disabled={submitting || restoring || !hasInput ||
        lastSubmitted === inputKey || checkingAnalysis ||
        Boolean(activeAnalysis && activeAnalysis.status !== "failed" && !activeAnalysis.taskId)}>
        {confirmed ? "已提交" : analyzing ? "正在分析…" : activeAnalysis?.status === "ready" ? "分析已完成" : "分析玩法"}
      </button>
      {versionEndpoint && <>
        <button type="button" disabled={submitting || !hasInput} onClick={() => void submit("save")}>保存草稿</button>
        <button type="button" disabled={submitting || restoring} onClick={restoreOriginal}>恢复原输入</button>
      </>}
      </div>
      {submissionMessage && <p className="notice" role="status">{submissionMessage}</p>}
    </section>
    <section aria-labelledby="progress-heading" className={`panel stack ${styles.progressPanel}`}>
      <div className={styles.progressGroup}>
        <h2 id="progress-heading" ref={progressHeading} tabIndex={-1}>生成进度</h2>
        {progressLabel && <span className="badge" role="status">{progressLabel}</span>}
      </div>
      {(!visibleTaskId || confirmed) && <AnalysisProgress status={activeAnalysis?.status} stage={activeAnalysis?.stage}
        reviewPassed={activeAnalysis?.reviewPassed} rejectionReason={activeAnalysis?.rejectionReason}
        confirming={submitting && activeAnalysis?.status === "ready"} confirmed={confirmed} blocked={Boolean(activeAnalysis?.blocked)}
        questionCount={activeAnalysis?.spec?.questions.length ?? 0} loading={restoring || checkingAnalysis}
        onOpen={activeAnalysis?.spec && !confirmed ? () => {
          setSubmissionMessage("");
          confirmation.current?.showModal();
        } : undefined} />}
      <section aria-labelledby="generation-progress-heading" className={styles.generationGroup}>
        <div className={styles.progressGroup}>
          <h3 id="generation-progress-heading">游戏生成</h3>
          {!visibleTaskId && <span className="meta">尚未开始</span>}
        </div>
        {visibleTaskId ? <TaskProgress key={visibleTaskId} taskId={visibleTaskId} onEdit={() => document.getElementById("game-idea")?.focus()} /> :
          <p className="meta">{analysisId ? "确认玩法规格后，即可开始生成。" : "提交创意后可查看玩法分析和生成进度。"}</p>}
      </section>
    </section>
    <GameplayConfirmation dialog={confirmation} analysisId={analysisId} spec={activeAnalysis?.spec} previousSpec={previousSpec}
      status={activeAnalysis?.status} blocked={activeAnalysis?.blocked} rejectionReason={activeAnalysis?.rejectionReason}
      busy={submitting} canSubmit={canSubmit} message={submissionMessage} idea={idea} ideaLimit={ideaLimit}
      attachmentNames={new Map(attachments.flatMap((item) => item.attachmentId ? [[item.attachmentId, item.name]] : []))}
      onAnswer={(updatedIdea) => void analyze(updatedIdea)} onConfirm={() => void submit("generate")} onRetry={() => void analyze()} />
    </div>
  );
}
