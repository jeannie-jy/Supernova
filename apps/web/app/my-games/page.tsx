import Link from "next/link";
import { generationErrors, generationStages, generationStatusLabels } from "@supernova/shared";
import { z } from "zod";
import { requireUser } from "../../src/auth/session";
import { generationHistory, historyStatus } from "../../src/generation/history";
import { generationTaskCost } from "../../src/generation/cost";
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
  const history = await generationHistory(user.id, { gameId, status, taskId, page });
  const { detail } = history;
  const cost = detail ? await generationTaskCost(user.id, detail.id) : [];
  const titles = new Map(history.works.map((work) => [work.id, work.title]));

  return (
    <main>
      <h1>我的作品</h1>
      <p>{user.displayName}</p>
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
