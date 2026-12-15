"use client";

import { useRef, useState, type ChangeEvent } from "react";
import { attachmentFormat, attachmentFormats, generationModeSchema, type GenerationMode } from "@supernova/shared";
import styles from "./composer.module.css";
import { TaskProgress } from "./task-progress";

const maxAttachments = 5;
const errors: Record<string, string> = {
  file_too_large: "文件超过大小上限。",
  unsupported_format: "不支持该文件格式。",
  format_mismatch: "文件内容与扩展名不符。请移除后选择正确文件。",
  upload_expired: "上传已过期。请移除后重新添加。",
  concurrent_limit: "已有任务在等待或运行，请等其中一项结束后再提交。",
  invalid_attachments: "部分附件暂不可用，请移除后重新上传。",
  invalid_input: "请检查创意和附件用途。",
  custom_generation_unavailable: "当前账号暂不可提交自定义玩法。",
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

export function CreateComposer({ limits, initialTaskId, editing, allowCustom }: {
  limits: { daily: number; concurrent: number }; initialTaskId?: string;
  allowCustom: boolean;
  editing?: { game: string; version?: string; draft: {
    idea: string; mode?: GenerationMode; attachments: { id: string; name?: string; purpose: string }[];
  } };
}) {
  const [idea, setIdea] = useState(editing?.draft.idea ?? "");
  const originalMode = editing?.draft.mode ?? "preset";
  const [mode, setMode] = useState<GenerationMode>(originalMode);
  const [attachments, setAttachments] = useState<Attachment[]>(() => editing?.draft.attachments.map(({ id, name, purpose }) => ({
    key: id, name: name ?? "附件暂不可用", purpose, attachmentId: id,
    status: name ? "ready" : "error", error: name ? undefined : "请移除此附件或重新上传。",
  })) ?? []);
  const [selectionError, setSelectionError] = useState("");
  const controllers = useRef(new Map<string, AbortController>());
  const submission = useRef<{ input: string; key: string } | undefined>(undefined);
  const [submitting, setSubmitting] = useState(false);
  const [submissionMessage, setSubmissionMessage] = useState("");
  const [taskId, setTaskId] = useState(initialTaskId);
  const [currentGame, setCurrentGame] = useState(editing?.game);
  const [lastSubmitted, setLastSubmitted] = useState<string>();

  const input = { mode, idea, attachments: attachments.map((item) => ({
    id: item.attachmentId ?? item.registration?.id, purpose: item.purpose,
  })) };
  const inputKey = JSON.stringify(input);
  const hasInput = Boolean(idea.trim()) && attachments.every((item) => item.status === "ready");
  const canSubmitMode = mode !== "custom" || allowCustom;
  const versionEndpoint = editing?.version && `/api/games/${editing.game}/versions/${editing.version}/generation`;

  async function submit(action: "generate" | "save" | "regenerate") {
    if (submitting || (action !== "regenerate" && !hasInput) ||
        (action === "generate" && (!canSubmitMode || lastSubmitted === inputKey))) return;
    const serialized = action === "regenerate" ? action : inputKey;
    if (submission.current?.input !== serialized) {
      submission.current = { input: serialized, key: crypto.randomUUID() };
    }
    setSubmitting(true);
    setSubmissionMessage("");
    try {
      const endpoint = action === "generate" ?
        (currentGame ? `/api/games/${currentGame}/generation-tasks` : "/api/generation-tasks") : versionEndpoint!;
      const payload = action === "save" ? { action, draft: input } :
        action === "regenerate" ? { action, idempotencyKey: submission.current.key } :
          { ...input, idempotencyKey: submission.current.key };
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
      if (action === "generate") setLastSubmitted(inputKey);
      setTaskId(result.taskId);
      setSubmissionMessage("任务已加入生成队列。");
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
    setAttachments((items) => [...items, ...additions]);
    additions.forEach((item) => void upload(item));
    event.target.value = "";
  }

  function remove(key: string) {
    controllers.current.get(key)?.abort();
    setAttachments((items) => items.filter((item) => item.key !== key));
  }

  return (
    <div className="split">
    <section aria-labelledby="create-composer-title" className="panel stack">
      <h2 id="create-composer-title">游戏创意</h2>
      {(allowCustom || originalMode === "custom") && <label className="field">生成方式
        <select value={mode} disabled={submitting} onChange={(event) => setMode(generationModeSchema.parse(event.target.value))}>
          <option value="preset">预设玩法</option>
          <option value="custom" disabled={!allowCustom}>自定义玩法</option>
        </select>
      </label>}
      {!canSubmitMode && <p className="notice">当前账号暂不可提交自定义玩法，可切换到预设玩法。</p>}
      <label className="field"><span className="sr-only">游戏创意</span>
        <textarea id="game-idea" aria-describedby="game-idea-hint" value={idea} maxLength={4000} disabled={submitting} onChange={(event) => setIdea(event.target.value)}
          rows={5} placeholder="例如：在冰洞里跳过两个缺口，击败守卫，拾取星核并抵达出口。" />
      </label>
      <p id="game-idea-hint" className="meta">默认使用像素风。描述横版跳跃的场景、缺口和守卫，平台会安排跟随镜头和角色动作。</p>
      <p className="meta">{idea.length} / 4000 字</p>
      <h3>附件</h3>
      {selectionError && <p className="notice notice-error" role="alert">{selectionError}</p>}
      {attachments.length > 0 && (
        <ul className={styles.attachments} aria-label="当前消息的附件">
          {attachments.map((item) => (
            <li key={item.key}>
              <div className={styles.attachmentHeading}><strong>{item.name}</strong>
              <p className={`badge ${item.status === "ready" ? "badge-success" : item.status === "error" ? "badge-danger" : ""}`} role="status">{item.status === "ready" ? "已上传" : item.status === "uploading" ? "上传中…" : item.error}</p></div>
              <label className="field">附件用途
                <input value={item.purpose} maxLength={250} disabled={submitting}
                  onChange={(event) => patch(item.key, { purpose: event.target.value })} />
              </label>
              <div className="actions">{item.status === "error" && item.file && <button type="button" onClick={() => void upload(item)}>重试</button>}
              <button type="button" disabled={submitting} onClick={() => remove(item.key)}>移除</button></div>
            </li>
          ))}
        </ul>
      )}
      <label className="field">添加附件
        <input aria-describedby="attachment-limits" type="file" accept={accept} multiple disabled={submitting} onChange={addFiles} />
      </label>
      <p className="meta" id="attachment-limits">最多 {maxAttachments} 个附件。TXT、MD、PDF、PNG、JPEG、WebP 最大 10 MiB，MP4 最大 30 MiB。</p>
      <p className="meta">每日最多提交 {limits.daily} 次，可同时排队或执行 {limits.concurrent} 项。</p>
      <div className={`actions ${styles.composerActions}`}>
      <button className="btn-primary" type="button" onClick={() => void submit("generate")} disabled={submitting || !hasInput || !canSubmitMode || lastSubmitted === inputKey}>
        {submitting ? "提交中…" : lastSubmitted === inputKey ? "已提交" : currentGame ? "用编辑内容生成" : "生成游戏"}
      </button>
      {versionEndpoint && <>
        <button type="button" disabled={submitting || !hasInput} onClick={() => void submit("save")}>保存草稿</button>
        <button type="button" disabled={submitting} onClick={() => void submit("regenerate")}>按原输入重新生成</button>
      </>}
      </div>
      {submissionMessage && <p className="notice" role="status">{submissionMessage}</p>}
    </section>
    {taskId ? <TaskProgress key={taskId} taskId={taskId} onEdit={() => document.getElementById("game-idea")?.focus()} /> : (
      <section className="panel stack"><h2>生成进度</h2><div className={styles.emptyProgress}>
        <strong>等待提交创意</strong><p className="meta">提交后可在这里查看生成阶段和结果。</p>
      </div></section>
    )}
    </div>
  );
}
