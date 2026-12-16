import Link from "next/link";
import { currentUser } from "../src/auth/session";
import { catalogFilters, catalogUrl, listPublishedGames, type CatalogSearchParams } from "../src/games/catalog";
import { CatalogCard } from "../src/games/catalog-card";
import styles from "../src/games/catalog.module.css";
import { SiteHeader } from "../src/ui/site-header";

export default async function Home({ searchParams }: { searchParams: Promise<CatalogSearchParams> }) {
  const filters = catalogFilters(await searchParams);
  const { page, query } = filters;
  const filtered = Boolean(query);
  const user = await currentUser().catch(() => undefined);
  const catalog = await listPublishedGames(filters, user?.id).catch(() => undefined);

  return (
    <div className={styles.discovery}>
      <SiteHeader active="discover" signedIn={Boolean(user)} />
      <main className={`shell ${styles.discoveryMain}`}>
        <div className="page-heading">
          <h1>发现游戏</h1>
          <p>浏览社区发布的短局游戏，或把自己的点子变成可玩的作品。</p>
        </div>
        <section aria-label="公开作品" className={styles.catalog}>
          <div className={styles.toolbar}>
            <form action="/" method="get" className={styles.filters} key={catalogUrl(filters)}>
              <label className={styles.search}><span className="sr-only">搜索作品</span>
                <input name="q" type="search" defaultValue={query} placeholder="搜索游戏、作者或简介" maxLength={120} />
              </label>
              <button type="submit">搜索</button>
            </form>
            {filtered ? <Link href="/" className="meta">清空条件</Link> : <span className="meta">最新发布</span>}
          </div>
          <div key={catalogUrl(filters)} className={styles.results} role="region" aria-label="游戏列表" tabIndex={0}>
            {!catalog ? (
              <div className="panel stack"><p>暂时无法读取作品。</p><div><a className="btn" href={catalogUrl(filters)}>重试</a></div></div>
            ) : catalog.games.length ? (
              <div className={`${styles.grid} ${!filtered && page === 1 && catalog.games.length >= 3 ? styles.bento : ""}`}>
                {catalog.games.map((game) => (
                  <CatalogCard key={game.id} game={game} detailsUrl={catalogUrl(filters, `/games/${game.id}`)}
                    returnTo={catalogUrl(filters)} signedIn={Boolean(user)} />
                ))}
              </div>
            ) : <p className="panel">{filtered ? "没有符合条件的作品。" : "暂无公开作品。"}</p>}
            {catalog && (page > 1 || catalog.hasNext) && (
              <nav className={styles.pagination} aria-label="作品分页">
                {page > 1 && <Link className="btn" href={catalogUrl({ ...filters, page: page - 1 })}>上一页</Link>}
                {catalog.hasNext && <Link className="btn" href={catalogUrl({ ...filters, page: page + 1 })}>下一页 ›</Link>}
              </nav>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
