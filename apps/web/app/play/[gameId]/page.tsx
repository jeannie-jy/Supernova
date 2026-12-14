import { PublicPlayer } from "../../../src/games/public-player";
import styles from "../../../src/games/catalog.module.css";
import { redirect } from "next/navigation";
import { findPublishedGame } from "../../../src/games/catalog";
import { reportGame, reportReasons } from "../../../src/games/reports";

const messages: Record<string, string> = {
  sent: "举报已受理。", duplicate: "你已经就此原因举报过该版本。",
  limited: "举报过于频繁，请稍后再试。", unavailable: "当前版本已变更，请刷新后重试。",
  invalid: "请检查举报原因和补充说明。",
};

export default async function PlayPage({ params, searchParams }: {
  params: Promise<{ gameId: string }>;
  searchParams: Promise<{ report?: string }>;
}) {
  const { gameId } = await params;
  const game = await findPublishedGame(gameId);
  const versionId = game?.currentVersion;
  const { report } = await searchParams;
  async function send(form: FormData) {
    "use server";
    if (!versionId) return;
    const result = await reportGame(gameId, versionId, { reason: form.get("reason"), description: form.get("description") });
    redirect(`/play/${gameId}?report=${result}#report`);
  }
  return (
    <main className={styles.page}>
      <h1>{game?.title ?? "Play"}</h1>
      {game?.instructions && <p>{game.instructions}</p>}
      {versionId ? <PublicPlayer gameId={gameId} runtimeOrigin={process.env.RUNTIME_ORIGIN ?? "http://127.0.0.1:8080"} /> :
        <p role="status">游戏暂不可用</p>}
      {report && Object.hasOwn(messages, report) && <p role="status">{messages[report]}</p>}
      {versionId && <details id="report" open={Boolean(report)}>
        <summary>举报游戏</summary>
        <form action={send}>
          <label htmlFor="report-reason">举报原因</label>
          <select id="report-reason" name="reason">
            {Object.entries(reportReasons).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <p><label>补充说明 <textarea name="description" maxLength={500} /></label></p>
          <button type="submit">提交举报</button>
        </form>
      </details>}
    </main>
  );
}
