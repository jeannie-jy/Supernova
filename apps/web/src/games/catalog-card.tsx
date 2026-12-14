import Link from "next/link";
import type { CatalogGame } from "./catalog";
import { setGameLike } from "./like-action";
import { setGameFavorite } from "./favorite-action";
import styles from "./catalog.module.css";

export function GameCover({ game }: { game: CatalogGame }) {
  if (!game.coverUrl) return <div className={styles.cover} role="img" aria-label="暂无封面" />;

  return <img className={styles.cover} src={game.coverUrl} alt="" loading="lazy" referrerPolicy="no-referrer" />;
}

export function FavoriteControl({ game, returnTo, signedIn }: {
  game: CatalogGame;
  returnTo: string;
  signedIn: boolean;
}) {
  if (!signedIn) return <Link href={`/login?next=${encodeURIComponent(returnTo)}`}>收藏</Link>;

  return (
    <form action={setGameFavorite.bind(null, game.id, returnTo)}>
      <input type="hidden" name="favorite" value={game.favorited ? "remove" : "add"} />
      <button type="submit">{game.favorited ? "取消收藏" : "收藏"}</button>
    </form>
  );
}

export function GameFacts({ game, returnTo, signedIn }: {
  game: CatalogGame;
  returnTo: string;
  signedIn: boolean;
}) {
  return (
    <div className={styles.facts}>
      <span>作者 {game.author}</span>
      {game.publishedAt && (
        <time dateTime={game.publishedAt.toISOString()}>
          {new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeZone: "UTC" }).format(game.publishedAt)}
        </time>
      )}
      <span>点赞 {game.likes}</span>
      {signedIn ? (
        <form action={setGameLike.bind(null, game.id, returnTo)}>
          <input type="hidden" name="like" value={game.liked ? "remove" : "add"} />
          <button type="submit">{game.liked ? "取消点赞" : "点赞"}</button>
        </form>
      ) : <Link href={`/login?next=${encodeURIComponent(returnTo)}`}>点赞</Link>}
      <FavoriteControl game={game} returnTo={returnTo} signedIn={signedIn} />
      <span>游玩 {game.plays}</span>
      {game.tags.length > 0 && (
        <ul className={styles.tags} aria-label="标签">
          {game.tags.map((tag, index) => <li key={`${tag}-${index}`}>{tag}</li>)}
        </ul>
      )}
    </div>
  );
}

export function CatalogCard({ game, detailsUrl, returnTo, signedIn }: {
  game: CatalogGame;
  detailsUrl: string;
  returnTo: string;
  signedIn: boolean;
}) {
  return (
    <article className={styles.card}>
      <Link href={detailsUrl} aria-label={`查看 ${game.title}`}><GameCover game={game} /></Link>
      <h3><Link href={detailsUrl}>{game.title}</Link></h3>
      <GameFacts game={game} returnTo={returnTo} signedIn={signedIn} />
      {game.description && <p className={styles.summary}>{game.description}</p>}
      <Link href={`/play/${game.id}`}>直接游玩</Link>
    </article>
  );
}
