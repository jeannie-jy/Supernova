import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { currentUser, requireUser } from "../../../src/auth/session";
import { createRemix, remixAttribution } from "../../../src/games/remix";
import { catalogFilters, catalogUrl, findPublishedGame, type CatalogSearchParams } from "../../../src/games/catalog";
import { GameCover, GameFacts } from "../../../src/games/catalog-card";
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
    <main className={styles.page}>
      <p><Link href={catalogUrl(filters)}>返回首页</Link></p>
      <h1>{game.title}</h1>
      <GameCover game={game} />
      <GameFacts game={game} returnTo={catalogUrl(filters, `/games/${gameId}`)} signedIn={Boolean(user)} />
      {attribution && <p>原作 <Link href={`/games/${attribution.gameId}`}>{attribution.title}</Link> · 作者 {attribution.author}</p>}
      {game.description && <p className={styles.detailText}>{game.description}</p>}
      {game.instructions && <section>
        <h2>玩法</h2>
        <p className={styles.detailText}>{game.instructions}</p>
      </section>}
      <Link href={`/play/${game.id}`}>直接游玩</Link>
      {game.allowRemix && <form action={remix}><button type="submit">Remix</button></form>}
    </main>
  );
}
