"use client";

import { useActionState, useState } from "react";
import styles from "../../../library.module.css";
import { VersionCover } from "../../../../../src/ui/version-cover";

type Values = {
  title: string;
  description: string;
  instructions: string;
  allowRemix: boolean;
};

export function PublishForm({ action, values, coverUrl, initialError, checking, updatesPublished }: {
  action: (previous: string, data: FormData) => Promise<string>;
  values: Values;
  coverUrl: string;
  initialError?: string;
  checking: boolean;
  updatesPublished: boolean;
}) {
  const [error, submit, pending] = useActionState(action, initialError ? "请检查必填字段和文字长度。" : "");
  const [draft, setDraft] = useState(values);

  return (
    <form action={submit} className={`split ${styles.publish}`}>
      <section className="panel stack">
        <h2>公开资料</h2>
        <label className="field">标题<input name="title" value={draft.title} required maxLength={80}
          onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></label>
        <label className="field">简介<textarea name="description" value={draft.description} required maxLength={800} rows={3}
          onChange={(event) => setDraft({ ...draft, description: event.target.value })} /></label>
        <label className="field">玩法说明<textarea name="instructions" value={draft.instructions} required maxLength={500} rows={3}
          onChange={(event) => setDraft({ ...draft, instructions: event.target.value })} /></label>
        <div className="notice">
          <label><input type="checkbox" name="allowRemix" checked={draft.allowRemix}
            onChange={(event) => setDraft({ ...draft, allowRemix: event.target.checked })} /> 允许 Remix</label>
          <p className="meta">其他创作者可复用允许公开的说明和素材。</p>
        </div>
        {error && <p className="notice notice-error" role="alert">{error}</p>}
        <div className={styles.publishAction}>
          <button className="btn-primary" type="submit" disabled={pending}>{pending ? "提交中…" : "提交发布检查"}</button>
        </div>
      </section>
      <section className="panel stack">
        <h2>封面预览</h2>
        <VersionCover className={styles.publishCover} src={coverUrl} eager />
        {updatesPublished && <p className="notice">检查通过后，公开链接才会切换至此版本。</p>}
        {checking && <p className="meta">可刷新页面查看最新审核结果。</p>}
      </section>
    </form>
  );
}
