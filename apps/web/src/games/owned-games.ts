import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { games, gameVersions, generationAttempts, publicationRequests } from "../db/schema";

export const visibilityLabels = {
  draft: "草稿", published: "已发布", withdrawn: "已下架", restricted: "受限",
};

export const publicationLabels = {
  pending: "等待检查", checking: "检查中", approved: "检查通过", rejected: "检查未通过",
  needs_review: "等待人工审核", superseded: "已被替代",
};

const titleSchema = z.object({ title: z.string().trim().min(1) });
function gameTitle(metadata: unknown, id: string) {
  return titleSchema.safeParse(metadata).data?.title ?? `作品 ${id.slice(0, 8)}`;
}

export async function listOwnedGames(userId: string) {
  const rows = await db.select({
    id: games.id, visibility: games.visibility, metadata: games.publishedMetadata,
    currentVersion: games.currentPublishedVersionId, sourceVersionId: games.sourceVersionId,
  }).from(games).where(eq(games.ownerId, userId))
    .orderBy(sql`(${games.visibility} = 'published') desc`, desc(games.publishedAt), desc(games.id));
  return rows.map(({ metadata, ...game }) => ({ ...game, title: gameTitle(metadata, game.id) }));
}

export async function ownedVersions(userId: string, gameId: string) {
  return db.select({
    id: gameVersions.id,
    number: gameVersions.versionNo,
    createdAt: gameVersions.createdAt,
    taskId: generationAttempts.taskId,
    status: sql<string | null>`(
      select ${publicationRequests.status} from ${publicationRequests}
      where ${publicationRequests.gameId} = ${games.id} and ${publicationRequests.versionId} = ${gameVersions.id}
      order by ${publicationRequests.createdAt} desc, ${publicationRequests.id} desc limit 1
    )`,
  }).from(games).innerJoin(gameVersions, eq(gameVersions.gameId, games.id))
    .innerJoin(generationAttempts, eq(gameVersions.attemptId, generationAttempts.id))
    .where(and(eq(games.id, gameId), eq(games.ownerId, userId)))
    .orderBy(desc(gameVersions.versionNo));
}

export async function ownedVersion(userId: string, gameId: string, versionId: string) {
  if (!z.uuid().safeParse(gameId).success || !z.uuid().safeParse(versionId).success) return undefined;
  const [version] = await db.select({
    id: gameVersions.id, number: gameVersions.versionNo, metadata: games.publishedMetadata,
  }).from(games).innerJoin(gameVersions, eq(gameVersions.gameId, games.id)).where(and(
    eq(games.id, gameId), eq(games.ownerId, userId), eq(gameVersions.id, versionId),
  ));
  return version && { id: version.id, number: version.number, title: gameTitle(version.metadata, gameId) };
}
