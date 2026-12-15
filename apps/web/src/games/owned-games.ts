import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { games, gameVersions, generationAttempts, generationStageResults, generationTasks, publicationRequests } from "../db/schema";

export const visibilityLabels = {
  draft: "草稿", published: "已发布", withdrawn: "已下架", restricted: "受限",
};

export const publicationLabels = {
  pending: "等待检查", checking: "检查中", approved: "检查通过", rejected: "检查未通过",
  needs_review: "等待人工审核", superseded: "已被替代",
};

const titleSchema = z.object({ title: z.string().trim().min(1) });
const planTitleSchema = z.object({ plan: titleSchema });
const coverSchema = z.string().refine((url) => /^https?:\/\//i.test(url) || /^\/(?![/\\])/.test(url));
const coverMetadata = z.object({ coverUrl: coverSchema });

function gameTitle(metadata: unknown, id: string, plan?: unknown) {
  return titleSchema.safeParse(metadata).data?.title ?? planTitleSchema.safeParse(plan).data?.plan.title ?? `作品 ${id.slice(0, 8)}`;
}

export async function listOwnedGames(userId: string) {
  const latestVersion = db.select({
    id: gameVersions.id, createdAt: gameVersions.createdAt, plan: generationStageResults.result,
  }).from(gameVersions).leftJoin(generationStageResults, and(
    eq(generationStageResults.attemptId, gameVersions.attemptId), eq(generationStageResults.stage, "plan_game"),
  )).where(eq(gameVersions.gameId, games.id)).orderBy(desc(gameVersions.versionNo)).limit(1).as("latest_version");
  const latestTask = db.select({
    id: generationTasks.id, status: generationTasks.status, createdAt: generationTasks.createdAt,
  }).from(generationTasks).where(eq(generationTasks.gameId, games.id))
    .orderBy(desc(generationTasks.createdAt), desc(generationTasks.id)).limit(1).as("latest_task");

  const rows = await db.select({
    id: games.id, visibility: games.visibility, metadata: games.publishedMetadata,
    currentVersion: games.currentPublishedVersionId, sourceVersionId: games.sourceVersionId,
    latestVersion: { id: latestVersion.id, createdAt: latestVersion.createdAt, plan: latestVersion.plan },
    latestTask: { id: latestTask.id, status: latestTask.status, createdAt: latestTask.createdAt },
    publishedAt: games.publishedAt,
  }).from(games).leftJoinLateral(latestVersion, sql`true`).leftJoinLateral(latestTask, sql`true`)
    .where(eq(games.ownerId, userId))
    .orderBy(sql`greatest(${latestVersion.createdAt}, ${latestTask.createdAt}, ${games.publishedAt}) desc nulls last`, desc(games.id));

  return rows.map(({ metadata, latestVersion: version, latestTask: task, publishedAt, ...game }) => {
    const dates = [version?.createdAt, task?.createdAt, publishedAt].filter((date): date is Date => Boolean(date));
    const updatedAt = dates.length ? new Date(Math.max(...dates.map((date) => date.getTime()))) : null;
    return {
      ...game, updatedAt, latestVersion: version?.id, latestTask: task,
      title: gameTitle(metadata, game.id, version?.plan),
      coverUrl: coverMetadata.safeParse(metadata).data?.coverUrl,
    };
  });
}

export async function ownedVersions(userId: string, gameId: string) {
  return db.select({
    id: gameVersions.id,
    number: gameVersions.versionNo,
    generationMode: gameVersions.generationMode,
    protocolVersion: gameVersions.runtimeProtocolVersion,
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
    id: gameVersions.id, number: gameVersions.versionNo, metadata: games.publishedMetadata, plan: generationStageResults.result,
  }).from(games).innerJoin(gameVersions, eq(gameVersions.gameId, games.id))
    .leftJoin(generationStageResults, and(
      eq(generationStageResults.attemptId, gameVersions.attemptId), eq(generationStageResults.stage, "plan_game"),
    )).where(and(
    eq(games.id, gameId), eq(games.ownerId, userId), eq(gameVersions.id, versionId),
  ));
  return version && { id: version.id, number: version.number, title: gameTitle(version.metadata, gameId, version.plan) };
}
