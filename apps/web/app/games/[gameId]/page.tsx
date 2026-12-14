import Link from "next/link";
import { notFound } from "next/navigation";
import { findPublishedGame } from "../../../src/games/catalog";
import { GameCover, GameFacts } from "../../../src/games/catalog-card";
import styles from "../../../src/games/catalog.module.css";

export default async function GameDetails({ params }: { params: Promise<{ gameId: string }> }) {
  const game = await findPublishedGame((await params).gameId);
  if (!game) notFound();

  return (
    <main>
      <p><Link href="/">返回首页</Link></p>
      <h1>{game.title}</h1>
      <GameCover game={game} />
      <GameFacts game={game} />
      {game.description && <p className={styles.detailText}>{game.description}</p>}
      {game.instructions && <section>
        <h2>玩法</h2>
        <p className={styles.detailText}>{game.instructions}</p>
      </section>}
      <Link href={`/play/${game.id}`}>直接游玩</Link>
    </main>
  );
}
