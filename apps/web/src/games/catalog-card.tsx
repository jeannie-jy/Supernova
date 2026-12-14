import Link from "next/link";
import type { CatalogGame } from "./catalog";
import { setGameLike } from "./like-action";
import { setGameFavorite } from "./favorite-action";
import styles from "./catalog.module.css";

const placeholderCovers = ["orbit", "reef", "dune", "moss"];
const publishedDate = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeZone: "UTC" });

export function GameCover({ game, eager = false }: { game: CatalogGame; eager?: boolean }) {
  const fallback = placeholderCovers[(game.id.codePointAt(0) ?? 0) % placeholderCovers.length];
  return (
    <img className={styles.cover} src={game.coverUrl ?? `/design/${fallback}.webp`}
      alt="" loading={eager ? "eager" : "lazy"} referrerPolicy="no-referrer" />
  );
}

export function FavoriteControl({ game, returnTo, signedIn, compact = false }: {
  game: CatalogGame;
  returnTo: string;
  signedIn: boolean;
  compact?: boolean;
}) {
  const label = game.favorited ? "取消收藏" : "收藏";
  const className = compact ? `btn ${styles.iconButton}` : "btn";
  const content = compact ? <span className={styles.bookmark} aria-hidden="true" /> : label;
  if (!signedIn) return <Link className={className} aria-label={label} href={loginUrl(returnTo)}>{content}</Link>;

  return (
    <form action={setGameFavorite.bind(null, game.id, returnTo)}>
      <input type="hidden" name="favorite" value={game.favorited ? "remove" : "add"} />
      <button className={className} type="submit" aria-label={label} aria-pressed={game.favorited}>{content}</button>
    </form>
  );
}

function loginUrl(returnTo: string) {
  return `/login?next=${encodeURIComponent(returnTo)}`;
}

function LikeControl({ game, returnTo, signedIn, compact }: {
  game: CatalogGame;
  returnTo: string;
  signedIn: boolean;
  compact?: boolean;
}) {
  const label = game.liked ? "取消点赞" : "点赞";
  const className = compact ? `btn ${styles.iconButton}` : "btn";
  const content = compact ? <span aria-hidden="true">{game.liked ? "♥" : "♡"}</span> : label;
  return signedIn ? (
    <form action={setGameLike.bind(null, game.id, returnTo)}>
      <input type="hidden" name="like" value={game.liked ? "remove" : "add"} />
      <button className={className} type="submit" aria-label={label} aria-pressed={game.liked}>{content}</button>
    </form>
  ) : <Link className={className} aria-label={label} href={loginUrl(returnTo)}>{content}</Link>;
}

export function GameFacts({ game }: { game: CatalogGame }) {
  return (
    <div className={styles.facts}>
      <span>{game.author}</span>
      {game.publishedAt && <time dateTime={game.publishedAt.toISOString()}>{publishedDate.format(game.publishedAt)}</time>}
      <span>{game.likes.toLocaleString("zh-CN")} 赞</span>
      <span>{game.plays.toLocaleString("zh-CN")} 次游玩</span>
    </div>
  );
}

export function GameTags({ tags }: { tags: string[] }) {
  return tags.length > 0 && (
    <ul className="badges" aria-label="标签">
      {tags.map((tag) => <li className="badge" key={tag}>{tag}</li>)}
    </ul>
  );
}

export function GameSocial({ game, returnTo, signedIn, compact }: {
  game: CatalogGame;
  returnTo: string;
  signedIn: boolean;
  compact?: boolean;
}) {
  return (
    <>
      <LikeControl game={game} returnTo={returnTo} signedIn={signedIn} compact={compact} />
      <FavoriteControl game={game} returnTo={returnTo} signedIn={signedIn} compact={compact} />
    </>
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
      <div className={styles.cardMedia}>
        <Link href={detailsUrl} aria-label={`查看 ${game.title}`}><GameCover game={game} /></Link>
        {game.tags[0] && <span className={`badge ${styles.coverTag}`}>{game.tags[0]}</span>}
        <div className={styles.cardSocial}><GameSocial game={game} returnTo={returnTo} signedIn={signedIn} compact /></div>
      </div>
      <div className={styles.cardContent}>
        <h3><Link href={detailsUrl}>{game.title}</Link></h3>
        {game.description && <p className={styles.summary}>{game.description}</p>}
        {game.tags.length > 1 && <GameTags tags={game.tags.slice(1)} />}
        <footer className={styles.cardFooter}>
          <GameFacts game={game} />
          <Link className={`btn ${styles.playLink}`} href={`/play/${game.id}`}><span aria-hidden="true">▶</span>直接游玩</Link>
        </footer>
      </div>
    </article>
  );
}
