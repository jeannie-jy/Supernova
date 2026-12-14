import { serviceIdentitySchema } from "@supernova/shared";
import Link from "next/link";
import { catalogPageNumber, listPublishedGames } from "../src/games/catalog";
import { CatalogCard } from "../src/games/catalog-card";
import styles from "../src/games/catalog.module.css";

const identity = serviceIdentitySchema.parse({
  platform: "Supernova",
  service: "web",
});

export default async function Home({ searchParams }: {
  searchParams: Promise<{ page?: string | string[] }>;
}) {
  const page = catalogPageNumber((await searchParams).page);
  const catalog = await listPublishedGames(page).catch(() => undefined);

  return (
    <main>
      <h1>{identity.platform}</h1>
      <nav aria-label="账号">
        <Link href="/create">Create</Link>{" "}
        <Link href="/my-games">我的作品</Link>{" "}
        <Link href="/settings/account">账号设置</Link>{" "}
        <Link href="/login">登录</Link>{" "}
        <Link href="/register">注册</Link>
      </nav>
      <section aria-labelledby="catalog-title">
        <h2 id="catalog-title">公开作品</h2>
        {!catalog ? (
          <p>暂时无法读取作品。<Link href={page === 1 ? "/" : `/?page=${page}`}>重试</Link></p>
        ) : catalog.games.length ? (
          <div className={styles.grid}>{catalog.games.map((game) => <CatalogCard key={game.id} game={game} />)}</div>
        ) : <p>暂无公开作品。</p>}
        {catalog && (page > 1 || catalog.hasNext) && (
          <nav aria-label="作品分页">
            {page > 1 && <Link href={page === 2 ? "/" : `/?page=${page - 1}`}>上一页</Link>}{" "}
            {catalog.hasNext && <Link href={`/?page=${page + 1}`}>下一页</Link>}
          </nav>
        )}
      </section>
    </main>
  );
}
