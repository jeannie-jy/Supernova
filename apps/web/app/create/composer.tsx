"use client";

import { useRef, useState, type ChangeEvent } from "react";
import { attachmentFormat, attachmentFormats } from "@supernova/shared";
import styles from "./composer.module.css";

const maxAttachments = 5;
const errors: Record<string, string> = {
  file_too_large: "文件超过大小上限。",
  unsupported_format: "不支持该文件格式。",
  format_mismatch: "文件内容与扩展名不符。请移除后选择正确文件。",
  upload_expired: "上传已过期。请移除后重新添加。",
};
const accept = Object.keys(attachmentFormats).map((key) => "." + key).join(",");

type UploadRegistration = { id: string; url: string; headers: Record<string, string> };
type Attachment = {
  file: File;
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

export function CreateComposer() {
  const [idea, setIdea] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [selectionError, setSelectionError] = useState("");
  const controllers = useRef(new Map<string, AbortController>());

  function patch(key: string, update: Partial<Attachment>) {
    setAttachments((items) => items.map((item) => item.key === key ? { ...item, ...update } : item));
  }

  async function upload(item: Attachment) {
    if (controllers.current.has(item.key)) return;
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
    const selected = new Set(attachments.map((item) => fileIdentity(item.file)));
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
      additions.push({ file, key: crypto.randomUUID(), purpose: "", status: "uploading" });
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
    <section aria-labelledby="create-composer-title" className={styles.composer}>
      <h2 id="create-composer-title">描述你的游戏</h2>
      <label>游戏创意
        <textarea value={idea} onChange={(event) => setIdea(event.target.value)}
          rows={5} placeholder="描述玩法、角色、风格或获胜条件" />
      </label>
      <label>添加附件
        <input aria-describedby="attachment-limits" type="file" accept={accept} multiple onChange={addFiles} />
      </label>
      <p id="attachment-limits">最多 {maxAttachments} 个附件。TXT、MD、PDF、PNG、JPEG、WebP 最大 10 MiB，MP4 最大 30 MiB。</p>
      {selectionError && <p role="alert">{selectionError}</p>}
      {attachments.length > 0 && (
        <ul aria-label="当前消息的附件">
          {attachments.map((item) => (
            <li key={item.key}>
              <strong>{item.file.name}</strong>
              <p role="status">{item.status === "ready" ? "已上传" : item.status === "uploading" ? "上传中…" : item.error}</p>
              <label>附件用途
                <input value={item.purpose} onChange={(event) => patch(item.key, { purpose: event.target.value })} />
              </label>
              {item.status === "error" && <button type="button" onClick={() => void upload(item)}>重试</button>}
              <button type="button" onClick={() => remove(item.key)}>移除</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
