import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "../../../../../src/auth/session";
import { publicationLabels } from "../../../../../src/games/owned-games";
import { publicationForm, publicationMetadata, submitPublication } from "../../../../../src/games/publication";

export default async function PublishPage({ params, searchParams }: {
  params: Promise<{ gameId: string; versionId: string }>;
  searchParams: Promise<{ error?: string; mode?: string }>;
}) {
  const ids = z.object({ gameId: z.uuid(), versionId: z.uuid() }).safeParse(await params);
  if (!ids.success) notFound();
  const { gameId, versionId } = ids.data;
  const { error, mode } = await searchParams;
  const editing = mode === "edit";
  const destination = `/my-games/${gameId}/publish/${versionId}${editing ? "?mode=edit" : ""}`;
  const user = await requireUser(destination);
  const state = await publicationForm(user.id, gameId, versionId);
  if (!state) notFound();

  async function submit(data: FormData) {
    "use server";
    const owner = await requireUser(destination);
    const tags = String(data.get("tags") ?? "").split(/[,，]/).map((tag) => tag.trim()).filter(Boolean);
    const metadata = publicationMetadata.safeParse({
      title: data.get("title"), description: data.get("description"), tags: [...new Set(tags)],
      instructions: data.get("instructions"), coverAssetId: data.get("cover") || null,
      allowRemix: data.get("allowRemix") === "on",
    });
    if (!metadata.success) redirect(destination + (editing ? "&" : "?") + "error=invalid");
    if (!await submitPublication(owner.id, gameId, versionId, metadata.data, editing)) notFound();
    redirect(destination);
  }

  return (
    <main>
      <Link href={`/my-games?game=${gameId}#version-history`}>返回版本历史</Link>
      <h1>{editing ? "修改公开资料" : "发布资料"}</h1>
      {state.status && <p role="status">{publicationLabels[state.status]}{state.reason && <> · {state.reason}</>}</p>}
      {error && <p role="alert">请检查必填字段和标签长度。</p>}
      <form action={submit}>
        <p><label>标题 <input name="title" defaultValue={state.values.title} required maxLength={80} /></label></p>
        <p><label>简介 <textarea name="description" defaultValue={state.values.description} required maxLength={800} /></label></p>
        <p><label>标签（逗号分隔） <input name="tags" defaultValue={state.values.tags.join("，")} /></label></p>
        <p><label>玩法说明 <textarea name="instructions" defaultValue={state.values.instructions} required maxLength={500} /></label></p>
        <p><label>封面素材 <select name="cover" defaultValue={state.values.coverAssetId ?? ""}>
          <option value="">使用默认封面</option>
          {state.covers.map((id) => <option value={id} key={id}>{id}</option>)}
        </select></label></p>
        <p><label><input type="checkbox" name="allowRemix" defaultChecked={state.values.allowRemix} />允许 Remix</label></p>
        <button type="submit">提交发布检查</button>
      </form>
    </main>
  );
}
