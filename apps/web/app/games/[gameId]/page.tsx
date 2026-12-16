import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { currentUser, requireUser } from "../../../src/auth/session";
import { createRemix, remixAttribution } from "../../../src/games/remix";
import { catalogFilters, catalogUrl, findPublishedGame, type CatalogSearchParams } from "../../../src/games/catalog";
import { SiteHeader } from "../../../src/ui/site-header";
import { GameCover, GameFacts, GameSocial } from "../../../src/games/catalog-card";
import { GameReport } from "../../../src/games/game-report";
import styles from "../../../src/games/catalog.module.css";

export default async function GameDetails({ params, searchParams }: {
  params: Promise<{ gameId: string }>;
  searchParams: Promise<CatalogSearchParams>;
}) {
  const [{ gameId }, query, user] = await Promise.all([params, searchParams, currentUser()]);
  const filters = catalogFilters(query);
  const game = await findPublishedGame(gameId, user?.id);
  if (!game) notFound();
  const attribution = remixAttribution(game.remixSeed);
  const versionId = game.currentVersion;
  async function remix() {
    "use server";
    const creator = await requireUser(`/games/${gameId}`);
    if (!versionId) notFound();
    const draft = await createRemix(creator.id, gameId, versionId);
    if (!draft) notFound();
    redirect(`/create?game=${draft}`);
  }

  return (
    <>
      <SiteHeader signedIn={Boolean(user)} />
      <main className="shell stack">
        <div><Link className="back-link" href={catalogUrl(filters)}>← 返回首页</Link></div>
        <div className={styles.detailGrid}>
          <GameCover game={game} eager />
          <section className="panel stack">
            <div className="badges">
              {game.allowRemix && <span className="badge badge-peach">允许 Remix</span>}
            </div>
            <h1>{game.title}</h1>
            <GameFacts game={game} />
            {game.description && <p className={styles.detailText}>{game.description}</p>}
            <div className={styles.detailActions}>
              <Link className="btn btn-primary" href={`/play/${game.id}`}><span aria-hidden="true">▶</span>开始游玩</Link>
              <div>
                <GameSocial game={game} returnTo={catalogUrl(filters, `/games/${gameId}`)} signedIn={Boolean(user)} />
                {game.allowRemix && <form action={remix}><button className="btn-soft" type="submit">Remix</button></form>}
              </div>
              {versionId && <GameReport gameId={gameId} versionId={versionId} title={game.title}
                returnTo={catalogUrl(filters, `/games/${gameId}`)} status={typeof query.report === "string" ? query.report : undefined} />}
            </div>
          </section>
        </div>
        {(game.instructions || attribution) && (
          <section className="panel panel-soft stack">
            <h2>玩法</h2>
            {game.instructions && <p className={styles.detailText}>{game.instructions}</p>}
            {attribution && <p>原作 <Link href={`/games/${attribution.gameId}`}>{attribution.title}</Link> · 作者 {attribution.author}</p>}
          </section>
        )}
      </main>
    </>
  );
}
