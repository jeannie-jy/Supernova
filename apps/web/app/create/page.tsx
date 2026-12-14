import { z } from "zod";
import { requireUser } from "../../src/auth/session";
import { latestGenerationTask } from "../../src/generation/progress";
import { CreateComposer } from "./composer";
import { generationLimits } from "../../src/generation/submit";
import { versionInput } from "../../src/generation/version-input";
import { remixDraft } from "../../src/games/remix";
import { logout } from "../login/actions";
import { resendVerification } from "../verify-email/actions";

export default async function CreatePage({
  searchParams,
}: {
  searchParams: Promise<{ verification?: string; task?: string; game?: string; version?: string }>;
}) {
  const user = await requireUser("/create");
  const { verification, task, game, version } = await searchParams;
  const canGenerate = Boolean(user.emailVerifiedAt || user.hasOAuthIdentity);
  const ids = z.object({ game: z.uuid(), version: z.uuid() }).safeParse({ game, version });
  const source = canGenerate && ids.success ? await versionInput(user.id, ids.data.game, ids.data.version) : undefined;
  const gameId = z.uuid().safeParse(game).data;
  const remix = canGenerate && gameId && !version ? await remixDraft(user.id, gameId) : undefined;
  const editing = source && ids.success ? { ...ids.data, draft: source.draft } :
    remix && gameId ? { game: gameId, version: undefined, draft: remix.draft } : undefined;
  const taskId = canGenerate ? z.uuid().safeParse(task).data ?? (editing ? undefined : await latestGenerationTask(user.id)) : undefined;
  const verificationMessage = verification === "sent" ? "验证邮件已发送。" :
    verification === "limited" ? "请等待一分钟后再重试。" :
    verification === "unavailable" ? "暂时无法发送，请稍后重试。" : "";

  return (
    <main>
      <h1>Create</h1>
      <p>{user.displayName}</p>
      {user.emailVerifiedAt ? (
        <p>邮箱已验证。</p>
      ) : user.hasOAuthIdentity ? (
        <p>第三方账号已登录。</p>
      ) : (
        <>
          <p>验证邮箱后可以生成游戏。</p>
          <form action={resendVerification}><button type="submit">重新发送验证邮件</button></form>
          {verificationMessage && <p role="status">{verificationMessage}</p>}
        </>
      )}
      {canGenerate && (game || version) && !editing && <p>此版本没有可编辑的创意快照。</p>}
      {remix && <p>原作《{remix.attribution.title}》 · 作者 {remix.attribution.author}</p>}
      {canGenerate && <CreateComposer key={editing?.version ?? editing?.game ?? "new"} limits={generationLimits()} initialTaskId={taskId} editing={editing} />}
      <form action={logout}><button type="submit">退出登录</button></form>
    </main>
  );
}
