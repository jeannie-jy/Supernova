import { z } from "zod";
import { requireUser } from "../../src/auth/session";
import { latestGenerationTask } from "../../src/generation/progress";
import { CreateComposer } from "./composer";
import { generationLimits } from "../../src/generation/submit";
import { customGenerationAllowed } from "../../src/generation/custom-access";
import { taskInput, versionInput } from "../../src/generation/version-input";
import { remixDraft } from "../../src/games/remix";
import Link from "next/link";
import { SiteHeader } from "../../src/ui/site-header";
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
  const requestedTaskId = canGenerate ? z.uuid().safeParse(task).data : undefined;
  const priorInput = requestedTaskId && !game && !version ? await taskInput(user.id, requestedTaskId) : undefined;
  const editing = source && ids.success ? { ...ids.data, draft: source.draft } :
    remix && gameId ? { game: gameId, version: undefined, draft: remix.draft } : priorInput;
  const taskId = canGenerate ? requestedTaskId ?? (editing ? undefined : await latestGenerationTask(user.id)) : undefined;
  const verificationMessage = verification === "sent" ? "验证邮件已发送。" :
    verification === "limited" ? "请等待一分钟后再重试。" :
    verification === "unavailable" ? "暂时无法发送，请稍后重试。" : "";

  return (
    <>
      <SiteHeader active="create" signedIn />
      <main className="shell">
        <div className="page-heading">
          <h1>创作游戏</h1>
          <p>描述你想玩的游戏，也可以添加文件、图片或视频素材。</p>
        </div>
        <div className="stack">
        {!canGenerate && (
          <section className="panel stack">
          <p>验证邮箱后可以生成游戏。</p>
          <form action={resendVerification}><button type="submit">重新发送验证邮件</button></form>
          {verificationMessage && <p className="notice" role="status">{verificationMessage}</p>}
          </section>
      )}
      {canGenerate && (game || version) && !editing && <p className="notice">此版本没有可编辑的创意快照。</p>}
      {remix && <p className="notice">原作《{remix.attribution.title}》 · 作者 {remix.attribution.author}</p>}
      {canGenerate && <CreateComposer key={editing?.version ?? requestedTaskId ?? editing?.game ?? "new"} limits={generationLimits()}
        initialTaskId={taskId} editing={editing} allowCustom={customGenerationAllowed(user.id)} />}
        <div><Link className="btn" href="/my-games?view=tasks">查看生成任务历史</Link></div>
        </div>
      </main>
    </>
  );
}
