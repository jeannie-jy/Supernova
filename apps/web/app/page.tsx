import Link from "next/link";
import { currentUser } from "../src/auth/session";
import { catalogFilters, catalogUrl, listPublishedGames, listPublishedTags, type CatalogSearchParams } from "../src/games/catalog";
import { CatalogCard } from "../src/games/catalog-card";
import styles from "../src/games/catalog.module.css";
import { SiteHeader } from "../src/ui/site-header";

export default async function Home({ searchParams }: { searchParams: Promise<CatalogSearchParams> }) {
  const filters = catalogFilters(await searchParams);
  const { page, query, tag } = filters;
  const filtered = Boolean(query || tag);
  const user = await currentUser().catch(() => undefined);
  const catalog = await Promise.all([listPublishedGames(filters, user?.id), listPublishedTags()])
    .then(([result, tags]) => ({ ...result, tags }))
    .catch(() => undefined);
  const tags = catalog?.tags ?? [];

  return (
    <>
      <SiteHeader active="discover" signedIn={Boolean(user)} />
      <main className="shell">
        <div className="page-heading">
          <h1>发现游戏</h1>
          <p>浏览社区发布的短局游戏，或把自己的点子变成可玩的作品。</p>
        </div>
        <section aria-label="公开作品" className="stack">
          <div className={styles.toolbar}>
            <form action="/" method="get" className={styles.filters} key={catalogUrl(filters)}>
              <label className={styles.search}><span className="sr-only">搜索作品</span>
                <input name="q" type="search" defaultValue={query} placeholder="搜索游戏、作者或简介" maxLength={120} />
              </label>
              {tag && <input type="hidden" name="tag" value={tag} />}
              <button type="submit">搜索</button>
            </form>
            <nav aria-label="作品标签" className={styles.filterTags}>
              {["", ...new Set([...tags, ...(tag ? [tag] : [])])].map((value) => (
                <Link key={value} className={`btn ${tag === value ? "btn-soft" : ""}`}
                  aria-current={tag === value ? "true" : undefined}
                  href={catalogUrl({ query, tag: value, page: 1 })}>{value || "全部"}</Link>
              ))}
            </nav>
            {filtered ? <Link href="/" className="meta">清空条件</Link> : <span className="meta">最新发布</span>}
          </div>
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
        </section>
      </main>
    </>
  );
}
