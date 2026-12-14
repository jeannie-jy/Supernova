import Link from "next/link";
import { requireUser } from "../../src/auth/session";
import { listFavoriteGames } from "../../src/games/catalog";
import { CatalogCard, FavoriteControl } from "../../src/games/catalog-card";
import styles from "../../src/games/catalog.module.css";

export default async function FavoritesPage() {
  const user = await requireUser("/favorites");
  const favorites = await listFavoriteGames(user.id);

  return (
    <main>
      <Link href="/">返回首页</Link>
      <h1>我的收藏</h1>
      {favorites.length === 0 ? <p>暂无收藏作品。</p> : (
        <div className={styles.grid}>
          {favorites.map((game) => game.available ? (
            <CatalogCard key={game.id} game={game} detailsUrl={`/games/${game.id}`}
              returnTo="/favorites" signedIn />
          ) : (
            <article className={styles.card} key={game.id}>
              <h2>作品暂不可用</h2>
              <FavoriteControl game={game} returnTo="/favorites" signedIn />
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
