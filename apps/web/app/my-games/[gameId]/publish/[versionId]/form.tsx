"use client";

import { useActionState, useState } from "react";
import styles from "../../../library.module.css";

type Values = {
  title: string;
  description: string;
  tags: string[];
  instructions: string;
  coverAssetId: string | null;
  allowRemix: boolean;
};

export function PublishForm({ action, values, coverIds, covers, initialError, checking, updatesPublished }: {
  action: (previous: string, data: FormData) => Promise<string>;
  values: Values;
  coverIds: string[];
  covers: { id?: string; url: string }[];
  initialError?: string;
  checking: boolean;
  updatesPublished: boolean;
}) {
  const [error, submit, pending] = useActionState(action, initialError ? "请检查必填字段和标签长度。" : "");
  const [draft, setDraft] = useState({ ...values, tags: values.tags.join("，"), coverAssetId: values.coverAssetId ?? "" });
  const preview = draft.coverAssetId ? covers.find(({ id }) => id === draft.coverAssetId)?.url : undefined;

  return (
    <form action={submit} className={`split ${styles.publish}`}>
      <section className="panel stack">
        <h2>公开资料</h2>
        <label className="field">标题<input name="title" value={draft.title} required maxLength={80}
          onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></label>
        <label className="field">简介<textarea name="description" value={draft.description} required maxLength={800} rows={3}
          onChange={(event) => setDraft({ ...draft, description: event.target.value })} /></label>
        <label className="field">标签（逗号分隔）<input name="tags" value={draft.tags}
          onChange={(event) => setDraft({ ...draft, tags: event.target.value })} /></label>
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
        <img className={styles.publishCover} src={preview ?? "/design/orbit.webp"} alt={preview ? "已选择的封面素材" : "默认封面示意"} referrerPolicy="no-referrer" />
        <label className="field">封面素材<select name="cover" value={draft.coverAssetId}
          onChange={(event) => setDraft({ ...draft, coverAssetId: event.target.value })}>
          <option value="">使用默认封面</option>
          {coverIds.map((id) => <option value={id} key={id}>{id}</option>)}
        </select></label>
        {updatesPublished && <p className="notice">检查通过后，公开链接才会切换至此版本。</p>}
        {checking && <p className="meta">可刷新页面查看最新审核结果。</p>}
      </section>
    </form>
  );
}
