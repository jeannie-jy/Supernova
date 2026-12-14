import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { games, users } from "../db/schema";

export const catalogPageSize = 12;
const visible = and(
  eq(games.visibility, "published"),
  sql`${games.currentPublishedVersionId} is not null`,
);
const metadataSchema = z.object({
  title: z.string().trim().min(1).catch("未命名作品"),
  description: z.string().catch(""),
  instructions: z.string().catch(""),
  tags: z.array(z.string()).catch([]),
  coverUrl: z.string().refine((value) =>
    /^https?:\/\//i.test(value) || /^\/(?![/\\])/.test(value),
  ).optional().catch(undefined),
});
const selection = {
  id: games.id,
  author: users.displayName,
  publishedAt: games.publishedAt,
  metadata: games.publishedMetadata,
};

function withMetadata(row: {
  id: string; author: string; publishedAt: Date | null; metadata: unknown;
}) {
  const { metadata, ...game } = row;
  const source = metadata && typeof metadata === "object" ? metadata : {};
  return { ...game, ...metadataSchema.parse(source) };
}

export type CatalogGame = ReturnType<typeof withMetadata>;

export function catalogPageNumber(value: string | string[] | undefined) {
  if (typeof value !== "string" || !/^\d{1,7}$/.test(value)) return 1;
  return Math.max(1, Number(value));
}

export async function listPublishedGames(page: number) {
  const rows = await db.select(selection).from(games)
    .innerJoin(users, eq(games.ownerId, users.id))
    .where(visible)
    .orderBy(sql`${games.publishedAt} desc nulls last`, desc(games.id))
    .limit(catalogPageSize + 1)
    .offset((page - 1) * catalogPageSize);
  return { games: rows.slice(0, catalogPageSize).map(withMetadata), hasNext: rows.length > catalogPageSize };
}

export async function findPublishedGame(id: string) {
  if (!z.uuid().safeParse(id).success) return undefined;
  const [row] = await db.select(selection).from(games)
    .innerJoin(users, eq(games.ownerId, users.id))
    .where(and(visible, eq(games.id, id)));
  return row ? withMetadata(row) : undefined;
}
