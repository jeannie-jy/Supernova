import { and, desc, eq, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { gameFavorites, gameLikes, gamePlays, games, users } from "../db/schema";

export const catalogPageSize = 12;
export const publishedGameCondition = and(
  eq(games.visibility, "published"),
  sql`${games.currentPublishedVersionId} is not null`,
);
const publishedTags = sql`${games.publishedMetadata} -> 'tags'`;
const metadataSchema = z.object({
  title: z.string().trim().min(1).catch("未命名作品"),
  description: z.string().catch(""),
  instructions: z.string().catch(""),
  tags: z.array(z.string()).catch([]),
  allowRemix: z.boolean().catch(false),
  coverUrl: z.string().refine((value) =>
    /^https?:\/\//i.test(value) || /^\/(?![/\\])/.test(value),
  ).optional().catch(undefined),
});
const selection = {
  id: games.id,
  author: users.displayName,
  publishedAt: games.publishedAt,
  metadata: games.publishedMetadata,
  currentVersion: games.currentPublishedVersionId,
  remixSeed: games.remixSeed,
};

function withMetadata(row: {
  currentVersion: string | null; remixSeed: unknown;
  id: string; author: string; publishedAt: Date | null; metadata: unknown;
  likes: number; liked: boolean; favorited: boolean; plays: number;
}) {
  const { metadata, ...game } = row;
  const source = metadata && typeof metadata === "object" ? metadata : {};
  return { ...game, ...metadataSchema.parse(source) };
}

export type CatalogGame = ReturnType<typeof withMetadata>;

function selectionFor(userId?: string) {
  return {
    ...selection,
    likes: sql<number>`(select count(*) from ${gameLikes} where ${gameLikes.gameId} = ${games.id})`.mapWith(Number),
    plays: sql<number>`(select count(*) from ${gamePlays} where ${gamePlays.gameId} = ${games.id})`.mapWith(Number),
    liked: sql<boolean>`exists (
      select 1 from ${gameLikes} where ${gameLikes.gameId} = ${games.id} and ${gameLikes.userId} = ${userId ?? null}
    )`,
    favorited: sql<boolean>`exists (
      select 1 from ${gameFavorites}
      where ${gameFavorites.gameId} = ${games.id} and ${gameFavorites.userId} = ${userId ?? null}
    )`,
  };
}

export function catalogPageNumber(value: string | string[] | undefined) {
  if (typeof value !== "string" || !/^\d{1,7}$/.test(value)) return 1;
  return Math.max(1, Number(value));
}

export type CatalogSearchParams = Record<string, string | string[] | undefined>;

export function catalogFilters(params: CatalogSearchParams) {
  return {
    query: typeof params.q === "string" ? params.q.trim().slice(0, 120) : "",
    tag: typeof params.tag === "string" ? params.tag : "",
    page: catalogPageNumber(params.page),
  };
}

type CatalogFilters = ReturnType<typeof catalogFilters>;

export function catalogUrl({ query, tag, page }: CatalogFilters, pathname = "/") {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  if (tag) params.set("tag", tag);
  if (page > 1) params.set("page", String(page));
  return params.size ? pathname + "?" + params.toString() : pathname;
}

export async function listPublishedTags() {
  const result = await db.execute<{ tag: string }>(sql`
    select distinct item.value #>> '{}' as tag
    from ${games}
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(${publishedTags}) = 'array' then ${publishedTags} else '[]'::jsonb end
    ) as item(value)
    where ${publishedGameCondition} and jsonb_typeof(item.value) = 'string' and item.value #>> '{}' <> ''
    order by tag
  `);
  return result.rows.map(({ tag }) => tag);
}

export async function listPublishedGames({ page, query, tag }: CatalogFilters, userId?: string) {
  const pattern = "%" + query.replace(/[\\%_]/g, "\\$&") + "%";
  const matchesQuery = query ? or(
    sql`${games.publishedMetadata} ->> 'title' ilike ${pattern}`,
    sql`${users.displayName} ilike ${pattern}`,
    sql`${games.publishedMetadata} ->> 'description' ilike ${pattern}`,
  ) : undefined;
  const matchesTag = tag ? sql`${publishedTags} @> jsonb_build_array(${tag}::text)` : undefined;

  const rows = await db.select(selectionFor(userId)).from(games)
    .innerJoin(users, eq(games.ownerId, users.id))
    .where(and(publishedGameCondition, matchesQuery, matchesTag))
    .orderBy(sql`${games.publishedAt} desc nulls last`, desc(games.id))
    .limit(catalogPageSize + 1)
    .offset((page - 1) * catalogPageSize);
  return { games: rows.slice(0, catalogPageSize).map(withMetadata), hasNext: rows.length > catalogPageSize };
}

export async function findPublishedGame(id: string, userId?: string) {
  if (!z.uuid().safeParse(id).success) return undefined;
  const [row] = await db.select(selectionFor(userId)).from(games)
    .innerJoin(users, eq(games.ownerId, users.id))
    .where(and(publishedGameCondition, eq(games.id, id)));
  return row ? withMetadata(row) : undefined;
}

export async function listFavoriteGames(userId: string) {
  const rows = await db.select({
    ...selectionFor(userId),
    visibility: games.visibility,
    publishedVersion: games.currentPublishedVersionId,
  }).from(gameFavorites)
    .innerJoin(games, eq(gameFavorites.gameId, games.id))
    .innerJoin(users, eq(games.ownerId, users.id))
    .where(eq(gameFavorites.userId, userId))
    .orderBy(desc(gameFavorites.createdAt), desc(games.id));

  return rows.map(({ visibility, publishedVersion, ...row }) => ({
    ...withMetadata(row),
    available: visibility === "published" && Boolean(publishedVersion),
  }));
}
