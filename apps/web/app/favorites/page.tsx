import { SiteHeader } from "../../src/ui/site-header";
import { requireUser } from "../../src/auth/session";
import { listFavoriteGames } from "../../src/games/catalog";
import { CatalogCard, FavoriteControl } from "../../src/games/catalog-card";
import styles from "../../src/games/catalog.module.css";

export default async function FavoritesPage() {
  const user = await requireUser("/favorites");
  const favorites = await listFavoriteGames(user.id);

  return (
    <>
      <SiteHeader signedIn />
      <main className="shell">
        <div className="page-heading"><h1>我的收藏</h1><p>此列表仅自己可见。</p></div>
        {favorites.length === 0 ? <p className="panel">暂无收藏作品。</p> : (
        <div className={styles.grid}>
          {favorites.map((game) => game.available ? (
            <CatalogCard key={game.id} game={game} detailsUrl={`/games/${game.id}`}
              returnTo="/favorites" signedIn />
          ) : (
            <article className={styles.card} key={game.id}>
              <div className={styles.unavailable} aria-hidden="true">☆</div>
              <div className={styles.cardContent}>
                <h2>作品暂不可用</h2>
                <p className="meta">这款游戏目前已停止公开。</p>
                <FavoriteControl game={game} returnTo="/favorites" signedIn />
              </div>
            </article>
          ))}
        </div>
      )}
      </main>
    </>
  );
}
