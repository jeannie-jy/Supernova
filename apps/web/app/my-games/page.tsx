import Link from "next/link";
import { redirect } from "next/navigation";
import { generationErrors, generationStages, generationStatusLabels } from "@supernova/shared";
import { z } from "zod";
import { requireUser } from "../../src/auth/session";
import { generationHistory, historyStatus } from "../../src/generation/history";
import { generationTaskCost } from "../../src/generation/cost";
import { listOwnedGames, ownedVersions, publicationLabels, visibilityLabels } from "../../src/games/owned-games";
import { withdrawPublication } from "../../src/games/publication";
import { SiteHeader } from "../../src/ui/site-header";
import styles from "./library.module.css";
import { VersionCover } from "../../src/ui/version-cover";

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
  const showTasks = params.view === "tasks" || Boolean(taskId || status || params.page);
  const collection = params.collection === "published" ? "published" : "draft";
  const page = typeof params.page === "string" && /^\d{1,5}$/.test(params.page) ? Math.max(1, Number(params.page)) : 1;
  const url = (targetPage = page, selected?: string) => {
    const query = new URLSearchParams({ view: "tasks" });
    if (gameId) query.set("game", gameId);
    if (status) query.set("status", status);
    if (targetPage > 1) query.set("page", String(targetPage));
    if (selected) query.set("task", selected);
    return query.size ? "/my-games?" + query.toString() : "/my-games";
  };
  const worksFilter = new URLSearchParams();
  if (params.collection === "published") worksFilter.set("collection", "published");
  if (gameId) worksFilter.set("game", gameId);
  const user = await requireUser(showTasks ? url(page, taskId) : worksFilter.size ? `/my-games?${worksFilter}` : "/my-games");
  const [history, works, versions] = await Promise.all([
    generationHistory(user.id, { gameId, status, taskId, page }),
    listOwnedGames(user.id),
    gameId ? ownedVersions(user.id, gameId) : [],
  ]);
  const selected = works.find((work) => work.id === gameId);
  const activeCollection = selected?.visibility === "published" ? "published" : selected ? "draft" : collection;
  async function withdraw() {
    "use server";
    if (!gameId) return;
    const owner = await requireUser("/my-games");
    await withdrawPublication(owner.id, gameId);
    redirect(`/my-games?game=${gameId}#version-history`);
  }
  const { detail } = history;
  const cost = detail ? await generationTaskCost(user.id, detail.id) : [];
  const titles = new Map(works.map((work) => [work.id, work.title]));

  return (
    <>
      <SiteHeader active="library" signedIn />
      <main className="shell stack">
        <div className={styles.heading}>
          <div className="page-heading"><h1>我的作品</h1><p>管理草稿、已发布作品、历史版本和生成任务。</p></div>
          <Link className="btn btn-primary" href="/create">＋ 新建游戏</Link>
        </div>
        <nav className="actions" aria-label="作品工作区">
          <Link className={`btn ${showTasks ? "" : "btn-dark"}`} aria-current={!showTasks ? "page" : undefined} href="/my-games">作品</Link>
          <Link className={`btn ${showTasks ? "btn-dark" : ""}`} aria-current={showTasks ? "page" : undefined} href={url(page, taskId)}>生成任务</Link>
        </nav>
        {!showTasks ? <div className="split">
          <section className="panel stack">
            <h2>作品列表</h2>
            <nav className="actions" aria-label="作品分类">
              <Link className={`btn ${activeCollection === "draft" ? "btn-soft" : ""}`} aria-current={activeCollection === "draft" ? "page" : undefined} href="/my-games?collection=draft">草稿</Link>
              <Link className={`btn ${activeCollection === "published" ? "btn-soft" : ""}`} aria-current={activeCollection === "published" ? "page" : undefined} href="/my-games?collection=published">已发布</Link>
            </nav>
      {(activeCollection === "published" ? ["published"] as const : ["draft", "withdrawn", "restricted"] as const).map((visibility) => {
        const group = works.filter((work) => work.visibility === visibility);
        if (!group.length && (visibility === "withdrawn" || visibility === "restricted")) return null;
        return (
          <section key={visibility} className="stack" aria-label={visibilityLabels[visibility]}>
            <h3>{visibilityLabels[visibility]}</h3>
            {group.length === 0 ? <p>暂无作品。</p> : (
              <ul className={styles.list}>{group.map((work) => (
                <li className={styles.project} data-selected={selected?.id === work.id || undefined} key={work.id}>
                  <VersionCover className={styles.projectCover} src={work.visibility === "published" && work.currentVersion
                    ? `/api/games/${work.id}/cover/${work.currentVersion}`
                    : work.latestVersion ? `/api/games/${work.id}/versions/${work.latestVersion}/cover` : undefined} />
                  <div className={styles.projectBody}>
                    <div className={styles.projectHeading}>
                      <Link aria-current={selected?.id === work.id ? "true" : undefined}
                        href={`/my-games?game=${work.id}#version-history`}><strong>{work.title}</strong></Link>
                      <span className={`badge ${work.latestTask?.status === "failed" ? "badge-danger" : work.latestVersion ? "badge-success" : ""}`}>
                        {work.visibility !== "draft" ? visibilityLabels[work.visibility] :
                          work.latestTask && work.latestTask.status !== "succeeded" ? generationStatusLabels[work.latestTask.status] :
                            work.latestVersion ? "可试玩草稿" : "草稿"}
                      </span>
                    </div>
                    {work.updatedAt && <time className="meta" dateTime={work.updatedAt.toISOString()}>{dateTime.format(work.updatedAt)} 更新</time>}
                    <div className="actions">
                      {work.latestVersion && <Link className="btn btn-primary" href={`/preview/${work.id}/${work.latestVersion}`}>预览</Link>}
                      {work.latestTask && work.latestTask.status !== "succeeded" &&
                        <Link className="btn" href={`/create?task=${work.latestTask.id}`}>{work.latestTask.status === "failed" ? "查看原因" : "查看进度"}</Link>}
                      {work.latestVersion && work.visibility !== "restricted" && (
                        <Link className="btn" href={`/my-games/${work.id}/publish/${work.latestVersion}`}>发布资料</Link>
                      )}
                    </div>
                  </div>
                </li>
              ))}</ul>
            )}
          </section>
        );
      })}
          </section>
      {selected ? (
        <section className="panel stack" aria-labelledby="version-history">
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
                <form action={withdraw}><button className="btn-danger" type="submit">确认下架</button></form>
              </details>
            </>
          )}
          {versions.length === 0 ? <p>暂无可预览版本。</p> : (
            <ol className={styles.rows} aria-label="作品版本">
              {versions.map((version) => (
                <li key={version.id} className="stack">
                  <strong>版本 {version.number}</strong>
                  <span className="badge">{version.generationMode === "custom" ? "自定义玩法" : "预设玩法"}</span>
                  <div className="meta"><time dateTime={version.createdAt.toISOString()}>{dateTime.format(version.createdAt)}</time>
                  {selected.visibility === "published" && selected.currentVersion === version.id && <> · 当前公开版本</>}
                  {version.status && Object.hasOwn(publicationLabels, version.status) &&
                    <> · {publicationLabels[version.status as keyof typeof publicationLabels]}</>}
                  </div>
                  <div className="actions"><Link className="btn btn-primary" href={`/preview/${selected.id}/${version.id}`}>预览版本 {version.number}</Link>
                  <Link className="btn" href={url(1, version.taskId)}>来源任务</Link>
                  {selected.visibility !== "restricted" && <><Link className="btn" href={`/create?game=${selected.id}&version=${version.id}`}>再次编辑或重新生成</Link></>}
                  {selected.visibility !== "restricted" && <><Link className="btn" href={`/my-games/${selected.id}/publish/${version.id}`}>发布资料</Link></>}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>
      ) : <section className="panel panel-soft stack"><h2>版本历史</h2><p>选择一部作品以查看可试玩和已发布的版本。</p></section>}
        </div> : <div className={`split ${styles.history}`}>
      <section className="panel stack">
      <h2>生成任务历史</h2>
      <form className="actions" action="/my-games" method="get">
        <input type="hidden" name="view" value="tasks" />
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
        <Link className="meta" href="/my-games?view=tasks">清空筛选</Link>
      </form>
      {history.tasks.length ? (
        <ul className={styles.list} aria-label="生成任务">
          {history.tasks.map((task) => (
            <li key={task.id}>
              <Link className={styles.work} aria-current={task.id === taskId ? "true" : undefined} href={url(page, task.id)}><span><strong>{titles.get(task.gameId)}</strong><br /><span className="meta">{dateTime.format(task.createdAt)}</span></span><span className={`badge ${task.status === "failed" ? "badge-danger" : task.status === "succeeded" ? "badge-success" : ""}`}>{generationStatusLabels[task.status]}</span></Link>
            </li>
          ))}
        </ul>
      ) : <p>没有符合条件的任务。</p>}
      {page > 1 && <Link href={url(page - 1)}>上一页</Link>}{" "}
      {history.hasNext && <Link href={url(page + 1)}>下一页</Link>}
      </section>
      {detail ? (
        <section className="panel stack" aria-labelledby="task-history-detail">
          <h2 id="task-history-detail">任务详情</h2>
          <Link href={`/create?task=${detail.id}`}>查看当前进度</Link>
          <h3>输入快照</h3>
          {detail.snapshot ? (
            <>
              <p className="meta">生成方式 · {detail.snapshot.mode === "custom" ? "自定义玩法" : "预设玩法"}</p>
              {detail.snapshot.gameplay && <details>
                <summary>提交前确认的玩法 · {detail.snapshot.gameplay.spec.title}</summary>
                <p>{detail.snapshot.gameplay.spec.ending.mode === "endless" ? "无尽玩法" : "有通关条件"}</p>
                <p className="meta">分析 {detail.snapshot.gameplay.analysisId} · 能力表 v{detail.snapshot.gameplay.capabilityVersion}</p>
                <ul>{[...detail.snapshot.gameplay.spec.rules, detail.snapshot.gameplay.spec.ending].map(({ id, acceptance }) =>
                  <li key={id}>{id} · {acceptance.expected}</li>)}</ul>
              </details>}
              <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{detail.snapshot.idea}</p>
              {detail.snapshot.attachments.length > 0 && (
                <ul aria-label="附件引用">
                  {detail.snapshot.attachments.map(({ id, purpose }) => <li key={id}>{id}{purpose && <> · {purpose}</>}</li>)}
                </ul>
              )}
            </>
          ) : <p>此任务没有可显示的创意快照。</p>}
          <h3>执行尝试</h3>
          <ol className={styles.rows} aria-label="历次尝试">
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
                {attempt.failedRules.length > 0 && <p>验收失败规则 · {attempt.failedRules.join("、")}</p>}
                {attempt.events.length > 0 && <details>
                  <summary>近期执行日志</summary>
                  <ol>{attempt.events.map((event) => <li key={event.seq}>
                    {event.stage} · {event.kind}{event.summary && <> · {event.summary}</>}
                  </li>)}</ol>
                </details>}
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
      ) : <section className="panel panel-soft stack"><h2>任务详情</h2><p>{taskId ? "任务暂不可用。" : "选择一条任务以查看输入快照、执行尝试和成本。"}</p></section>}
        </div>}
      </main>
    </>
  );
}
