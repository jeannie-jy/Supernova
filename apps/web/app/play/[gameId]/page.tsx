import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "../../../src/auth/session";
import { findPublishedGame } from "../../../src/games/catalog";
import { GameCover } from "../../../src/games/catalog-card";
import { PublicPlayer } from "../../../src/games/public-player";
import { ReportDialog } from "../../../src/games/report-dialog";
import { reportGame, reportReasons } from "../../../src/games/reports";
import styles from "../../../src/games/player.module.css";
import { SiteHeader } from "../../../src/ui/site-header";

const messages: Record<string, string> = {
  sent: "举报已受理。", duplicate: "你已经就此原因举报过该版本。",
  limited: "举报过于频繁，请稍后再试。", unavailable: "当前版本已变更，请刷新后重试。",
  invalid: "请检查举报原因和补充说明。",
};

export default async function PlayPage({ params, searchParams }: {
  params: Promise<{ gameId: string }>;
  searchParams: Promise<{ report?: string }>;
}) {
  const [{ gameId }, { report }, user] = await Promise.all([params, searchParams, currentUser()]);
  const game = await findPublishedGame(gameId);
  const versionId = game?.currentVersion;
  async function send(form: FormData) {
    "use server";
    if (!versionId) return;
    const result = await reportGame(gameId, versionId, { reason: form.get("reason"), description: form.get("description") });
    redirect(`/play/${gameId}?report=${result}#report`);
  }

  return (
    <>
      <SiteHeader signedIn={Boolean(user)} />
      <main className="shell">
        <nav aria-label="返回链接" className="actions">
          <Link href="/" className="back-link">← 返回首页</Link>
          {game && <Link className="back-link" href={`/games/${gameId}`}>游戏详情</Link>}
        </nav>
        <div className="page-heading">
          <h1>{game?.title ?? "游戏暂不可用"}</h1>
          {game && <p>{game.author} 发布 · {game.plays.toLocaleString("zh-CN")} 次游玩</p>}
        </div>
        <div id="report" className="stack">
          {report && Object.hasOwn(messages, report) && (
            <p className={`notice ${report === "sent" ? "" : "notice-error"}`} role="status">{messages[report]}</p>
          )}
          {game && versionId ? (
            <PublicPlayer gameId={gameId} runtimeOrigin={process.env.RUNTIME_ORIGIN ?? "http://127.0.0.1:8080"}
              instructions={game.instructions ?? undefined} cover={<GameCover game={game} eager />}
              options={<ReportDialog title={game.title}>
                <form className="stack report-form" action={send} id="report-form">
                  <fieldset className={styles.reasons}>
                    <legend>举报原因</legend>
                    {Object.entries(reportReasons).map(([value, label]) => (
                      <label key={value}><input type="radio" name="reason" value={value} required />{label}</label>
                    ))}
                  </fieldset>
                  <label className="field">补充说明（选填）<textarea name="description" maxLength={500} rows={3} /></label>
                </form>
              </ReportDialog>} />
          ) : <p className="panel" role="status">该游戏暂不可游玩。</p>}
        </div>
      </main>
    </>
  );
}
