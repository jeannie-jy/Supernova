import Link from "next/link";
import { redirect } from "next/navigation";
import { generationErrors, generationStages, generationStatusLabels } from "@supernova/shared";
import { z } from "zod";
import { requireUser } from "../../src/auth/session";
import { generationHistory, historyStatus } from "../../src/generation/history";
import { generationTaskCost } from "../../src/generation/cost";
import { listOwnedGames, ownedVersions, publicationLabels, visibilityLabels } from "../../src/games/owned-games";
import { withdrawPublication } from "../../src/games/publication";
import { logout } from "../login/actions";

const dateTime = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Shanghai" });
const costCategories: Record<string, string> = {
  moderation: "审核", text: "文字", vision: "视觉", transcription: "语音转写", image: "生图",
};

export default async function MyGamesPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const gameId = z.uuid().safeParse(params.game).data;
  const status = historyStatus.safeParse(params.status).data;
  const taskId = z.uuid().safeParse(params.task).data;
  const page = typeof params.page === "string" && /^\d{1,5}$/.test(params.page) ? Math.max(1, Number(params.page)) : 1;
  const url = (targetPage = page, selected?: string) => {
    const query = new URLSearchParams();
    if (gameId) query.set("game", gameId);
    if (status) query.set("status", status);
    if (targetPage > 1) query.set("page", String(targetPage));
    if (selected) query.set("task", selected);
    return query.size ? "/my-games?" + query.toString() : "/my-games";
  };
  const user = await requireUser(url(page, taskId));
  const [history, works, versions] = await Promise.all([
    generationHistory(user.id, { gameId, status, taskId, page }),
    listOwnedGames(user.id),
    gameId ? ownedVersions(user.id, gameId) : [],
  ]);
  const selected = works.find((work) => work.id === gameId);
  async function withdraw() {
    "use server";
    if (!gameId) return;
    const owner = await requireUser("/my-games");
    await withdrawPublication(owner.id, gameId);
    redirect(`/my-games?game=${gameId}#version-history`);
  }
  const { detail } = history;
  const cost = detail ? await generationTaskCost(user.id, detail.id) : [];
  const titles = new Map(history.works.map((work) => [work.id, work.title]));

  return (
    <main>
      <h1>我的作品</h1>
      <p>{user.displayName}</p>
      <Link href="/create">创建游戏</Link>
      {(["published", "draft", "withdrawn", "restricted"] as const).map((visibility) => {
        const group = works.filter((work) => work.visibility === visibility);
        if (!group.length && (visibility === "withdrawn" || visibility === "restricted")) return null;
        return (
          <section key={visibility} aria-label={visibilityLabels[visibility]}>
            <h2>{visibilityLabels[visibility]}</h2>
            {group.length === 0 ? <p>暂无作品。</p> : (
              <ul>{group.map((work) => (
                <li key={work.id}><Link href={`/my-games?game=${work.id}#version-history`}>{work.title}</Link></li>
              ))}</ul>
            )}
          </section>
        );
      })}
      {selected && (
        <section aria-labelledby="version-history">
          <h2 id="version-history">版本历史 · {selected.title}</h2>
          {selected.visibility === "draft" && selected.sourceVersionId && (
            <Link href={`/create?game=${selected.id}`}>继续创作 Remix</Link>
          )}
          {selected.visibility === "published" && selected.currentVersion && (
            <>
              <p><Link href={`/games/${selected.id}`}>打开公开页面</Link>{" · "}
                <Link href={`/my-games/${selected.id}/publish/${selected.currentVersion}?mode=edit`}>修改公开资料</Link>
              </p>
              <details>
                <summary>主动下架</summary>
                <p>确认后将停止公开展示和游玩。你仍可在这里预览版本。</p>
                <form action={withdraw}><button type="submit">确认下架</button></form>
              </details>
            </>
          )}
          {versions.length === 0 ? <p>暂无可预览版本。</p> : (
            <ol aria-label="作品版本">
              {versions.map((version) => (
                <li key={version.id}>
                  <Link href={`/preview/${selected.id}/${version.id}`}>预览版本 {version.number}</Link>
                  {" · "}<time dateTime={version.createdAt.toISOString()}>{dateTime.format(version.createdAt)}</time>
                  {selected.visibility === "published" && selected.currentVersion === version.id && <> · 当前公开版本</>}
                  {version.status && Object.hasOwn(publicationLabels, version.status) &&
                    <> · {publicationLabels[version.status as keyof typeof publicationLabels]}</>}
                  {" · "}<Link href={url(1, version.taskId)}>来源任务</Link>
                  {selected.visibility !== "restricted" && <> · <Link href={`/create?game=${selected.id}&version=${version.id}`}>再次编辑或重新生成</Link></>}
                  {selected.visibility !== "restricted" && <> · <Link href={`/my-games/${selected.id}/publish/${version.id}`}>发布资料</Link></>}
                </li>
              ))}
            </ol>
          )}
        </section>
      )}
      <h2>生成任务历史</h2>
      <form action="/my-games" method="get">
        <label htmlFor="history-game">作品</label>
          <select id="history-game" name="game" defaultValue={gameId ?? ""}>
            <option value="">全部作品</option>
            {history.works.map((work) => <option key={work.id} value={work.id}>{work.title}</option>)}
          </select>
        {" "}
        <label htmlFor="history-status">状态</label>
          <select id="history-status" name="status" defaultValue={status ?? ""}>
            <option value="">全部状态</option>
            {historyStatus.options.map((value) => <option key={value} value={value}>{generationStatusLabels[value]}</option>)}
          </select>
        {" "}
        <button type="submit">筛选</button>{" "}
        <Link href="/my-games">清空筛选</Link>
      </form>
      {history.tasks.length ? (
        <ul aria-label="生成任务">
          {history.tasks.map((task) => (
            <li key={task.id}>
              <Link href={url(page, task.id)}>{titles.get(task.gameId)} · {dateTime.format(task.createdAt)} · {generationStatusLabels[task.status]}</Link>
            </li>
          ))}
        </ul>
      ) : <p>没有符合条件的任务。</p>}
      {page > 1 && <Link href={url(page - 1)}>上一页</Link>}{" "}
      {history.hasNext && <Link href={url(page + 1)}>下一页</Link>}
      {taskId && !detail && <p>任务暂不可用。</p>}
      {detail && (
        <section aria-labelledby="task-history-detail">
          <h2 id="task-history-detail">任务详情</h2>
          <Link href={`/create?task=${detail.id}`}>查看当前进度</Link>
          <h3>输入快照</h3>
          {detail.snapshot ? (
            <>
              <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{detail.snapshot.idea}</p>
              {detail.snapshot.attachments.length > 0 && (
                <ul aria-label="附件引用">
                  {detail.snapshot.attachments.map(({ id, purpose }) => <li key={id}>{id}{purpose && <> · {purpose}</>}</li>)}
                </ul>
              )}
            </>
          ) : <p>此任务没有可显示的创意快照。</p>}
          <h3>执行尝试</h3>
          <ol aria-label="历次尝试">
            {detail.attempts.map((attempt) => (
              <li key={attempt.id}>
                第 {attempt.number} 次尝试 · {generationStatusLabels[attempt.status]}
                {attempt.stage && Object.hasOwn(generationStages, attempt.stage) && <> · {generationStages[attempt.stage as keyof typeof generationStages]}</>}
                {attempt.startedAt && <> · 开始于 {dateTime.format(attempt.startedAt)}</>}
                {attempt.finishedAt && <> · 结束于 {dateTime.format(attempt.finishedAt)}</>}
                {attempt.status === "failed" && <p>{
                  attempt.failureCode && Object.hasOwn(generationErrors, attempt.failureCode)
                    ? generationErrors[attempt.failureCode as keyof typeof generationErrors] : generationErrors.internal_error
                }</p>}
                {attempt.versionId && <p><Link href={`/preview/${detail.gameId}/${attempt.versionId}`}>预览版本 {attempt.versionNo}</Link></p>}
              </li>
            ))}
          </ol>
          <h3>模型估算成本</h3>
          {cost.length ? (
            <ul aria-label="模型估算成本">
              {cost.map(({ category, currency, calls, unknownCalls, estimatedNanodollars }) => (
                <li key={category + currency}>
                  {costCategories[category] ?? category} · {calls} 次调用
                  {estimatedNanodollars !== null && <> · {currency} {(Number(estimatedNanodollars) / 1e9).toFixed(6)}</>}
                  {unknownCalls > 0 && <> · {unknownCalls} 次待核对</>}
                </li>
              ))}
            </ul>
          ) : <p>暂无模型用量记录。</p>}
        </section>
      )}
      <form action={logout}><button type="submit">退出登录</button></form>
    </main>
  );
}
