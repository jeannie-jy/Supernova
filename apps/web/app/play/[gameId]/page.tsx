import Link from "next/link";
import { currentUser } from "../../../src/auth/session";
import { findPublishedGame } from "../../../src/games/catalog";
import { GameCover } from "../../../src/games/catalog-card";
import { PublicPlayer } from "../../../src/games/public-player";
import { GameReport } from "../../../src/games/game-report";
import { SiteHeader } from "../../../src/ui/site-header";

export default async function PlayPage({ params, searchParams }: {
  params: Promise<{ gameId: string }>;
  searchParams: Promise<{ report?: string }>;
}) {
  const [{ gameId }, { report }, user] = await Promise.all([params, searchParams, currentUser()]);
  const game = await findPublishedGame(gameId);
  const versionId = game?.currentVersion;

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
        {game && versionId ? (
            <PublicPlayer gameId={gameId} runtimeOrigin={process.env.RUNTIME_ORIGIN ?? "http://127.0.0.1:8080"}
              instructions={game.instructions ?? undefined} cover={<GameCover game={game} eager />}
              options={<GameReport gameId={gameId} versionId={versionId} title={game.title}
                returnTo={`/play/${gameId}`} status={report} />} />
        ) : <p className="panel" role="status">该游戏暂不可游玩。</p>}
      </main>
    </>
  );
}
