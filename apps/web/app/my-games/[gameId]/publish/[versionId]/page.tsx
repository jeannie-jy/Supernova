import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "../../../../../src/auth/session";
import { SiteHeader } from "../../../../../src/ui/site-header";
import { privateCoverPreviews } from "../../../../../src/games/artifact-access";
import { PublishForm } from "./form";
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

  const covers = await privateCoverPreviews(user.id, gameId, versionId).catch(() => []);

  async function submit(_message: string, data: FormData) {
    "use server";
    const owner = await requireUser(destination);
    const tags = String(data.get("tags") ?? "").split(/[,，]/).map((tag) => tag.trim()).filter(Boolean);
    const metadata = publicationMetadata.safeParse({
      title: data.get("title"), description: data.get("description"), tags: [...new Set(tags)],
      instructions: data.get("instructions"), coverAssetId: data.get("cover") || null,
      allowRemix: data.get("allowRemix") === "on",
    });
    if (!metadata.success) return "请检查必填字段和标签长度。";
    if (!await submitPublication(owner.id, gameId, versionId, metadata.data, editing)) notFound();
    redirect(destination);
  }

  return (
    <>
      <SiteHeader active="library" signedIn />
      <main className="shell">
        <Link className="back-link" href={`/my-games?game=${gameId}#version-history`}>← 返回版本历史</Link>
        <div className="page-heading">
          <h1>{editing ? "修改公开资料" : "发布资料"}</h1>
          <p>确认公开资料和封面，然后提交版本 {state.number} 的发布检查。</p>
        </div>
        {state.status && <p className={`notice ${state.status === "rejected" ? "notice-error" : ""}`} role="status">
          {publicationLabels[state.status]}{state.reason && <> · {state.reason}</>}
        </p>}
        <PublishForm action={submit} values={state.values} coverIds={state.covers} covers={covers} initialError={error}
          checking={state.status === "pending" || state.status === "checking" || state.status === "needs_review"}
          updatesPublished={state.updatesPublished} />
      </main>
    </>
  );
}
