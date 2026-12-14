import { serviceIdentitySchema } from "@supernova/shared";
import Link from "next/link";
import { currentUser } from "../src/auth/session";
import { catalogFilters, catalogUrl, listPublishedGames, listPublishedTags, type CatalogSearchParams } from "../src/games/catalog";
import { CatalogCard } from "../src/games/catalog-card";
import styles from "../src/games/catalog.module.css";

const identity = serviceIdentitySchema.parse({
  platform: "Supernova",
  service: "web",
});

export default async function Home({ searchParams }: {
  searchParams: Promise<CatalogSearchParams>;
}) {
  const filters = catalogFilters(await searchParams);
  const { page, query, tag } = filters;
  const filtered = Boolean(query || tag);
  const catalog = await currentUser().then(async (user) => {
    const [result, tags] = await Promise.all([listPublishedGames(filters, user?.id), listPublishedTags()]);
    return { ...result, tags, signedIn: Boolean(user) };
  })
    .catch(() => undefined);
  const tags = catalog?.tags ?? [];

  return (
    <main className={styles.page}>
      <h1>{identity.platform}</h1>
      <nav aria-label="账号">
        <Link href="/create">Create</Link>{" "}
        <Link href="/my-games">我的作品</Link>{" "}
        <Link href="/settings/account">账号设置</Link>{" "}
        {catalog?.signedIn && <><Link href="/favorites">我的收藏</Link>{" "}</>}
        <Link href="/login">登录</Link>{" "}
        <Link href="/register">注册</Link>
      </nav>
      <section aria-labelledby="catalog-title">
        <h2 id="catalog-title">公开作品</h2>
        <form action="/" method="get" className={styles.filters} key={catalogUrl(filters)}>
          <label>搜索作品<input name="q" type="search" defaultValue={query} maxLength={120} /></label>
          <label>标签
            <select name="tag" defaultValue={tag}>
              <option value="">全部标签</option>
              {tag && !tags.includes(tag) && <option value={tag}>{tag}</option>}
              {tags.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
          <button type="submit">搜索</button>
          {filtered && <Link href="/">清空条件</Link>}
        </form>
        {!catalog ? (
          <p>暂时无法读取作品。<a href={catalogUrl(filters)}>重试</a></p>
        ) : catalog.games.length ? (
          <div className={styles.grid}>{catalog.games.map((game) => (
            <CatalogCard key={game.id} game={game} detailsUrl={catalogUrl(filters, `/games/${game.id}`)}
              returnTo={catalogUrl(filters)} signedIn={catalog.signedIn} />
          ))}</div>
        ) : <p>{filtered ? "没有符合条件的作品。" : "暂无公开作品。"}</p>}
        {catalog && (page > 1 || catalog.hasNext) && (
          <nav aria-label="作品分页">
            {page > 1 && <Link href={catalogUrl({ ...filters, page: page - 1 })}>上一页</Link>}{" "}
            {catalog.hasNext && <Link href={catalogUrl({ ...filters, page: page + 1 })}>下一页</Link>}
          </nav>
        )}
      </section>
    </main>
  );
}
