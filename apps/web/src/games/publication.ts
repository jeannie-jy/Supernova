import { customGamePlanSchema, publicationMetadata } from "@supernova/shared";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { fromDrizzle } from "pg-boss";
import { z } from "zod";
import { db } from "../db";
import { games, gameVersions, generationStageResults, publicationRequests } from "../db/schema";
import { publicationQueue } from "../generation/queue";
import { getBoss } from "../generation/submit";

export { publicationMetadata };

const imageResources = z.array(z.object({ id: z.string().optional(), mediaType: z.string() })).catch([]);
const planned = z.object({ plan: z.object({
  title: z.string(), premise: z.string(), mode: z.string(),
  pixelLevel: z.object({ guardianHealth: z.number().nullable() }).optional(),
}) });

export async function publicationForm(userId: string, gameId: string, versionId: string) {
  const [version] = await db.select({
    resources: gameVersions.resourceIndex, visibility: games.visibility, plan: generationStageResults.result,
    number: gameVersions.versionNo, currentVersion: games.currentPublishedVersionId,
  }).from(gameVersions).innerJoin(games, eq(gameVersions.gameId, games.id)).leftJoin(generationStageResults, and(
    eq(generationStageResults.attemptId, gameVersions.attemptId), eq(generationStageResults.stage, "plan_game"),
  )).where(and(eq(games.id, gameId), eq(gameVersions.id, versionId), eq(games.ownerId, userId)));
  if (!version || version.visibility === "restricted") return undefined;
  const [saved] = await db.select().from(publicationRequests)
    .where(and(eq(publicationRequests.gameId, gameId), eq(publicationRequests.versionId, versionId)))
    .orderBy(desc(publicationRequests.publicationRevision), desc(publicationRequests.id)).limit(1);
  const plan = planned.safeParse(version.plan).data?.plan;
  const customPlan = z.object({ plan: customGamePlanSchema }).safeParse(version.plan).data?.plan;
  const covers = coverOptions(version.resources);
  const values = publicationMetadata.safeParse(saved?.metadataSnapshot).data ?? {
    title: customPlan?.title ?? plan?.title ?? "未命名作品",
    description: customPlan?.premise ?? plan?.premise ?? "",
    tags: customPlan ? ["自定义玩法"] : plan ? [plan.mode === "platformer" ? "平台跳跃" : "休闲"] : [],
    instructions: customPlan
      ? customPlan.controls.map(({ key, action }) => `${key} · ${action}`).join("\n").slice(0, 500)
      : plan?.pixelLevel?.guardianHealth ? "方向键移动，空格跳跃，J 攻击，R 重开。击败守卫后拾取星核并抵达终点。"
        : plan?.mode === "platformer" ? "方向键移动，空格跳跃，R 重开。" : "使用方向键移动。",
    coverAssetId: covers[0] ?? null,
    allowRemix: false,
  };
  return { values, covers, status: saved?.status, reason: saved?.reviewReason,
    number: version.number, updatesPublished: version.visibility === "published" && version.currentVersion !== versionId };
}

function coverOptions(index: unknown) {
  return imageResources.parse(index).flatMap(({ id, mediaType }) =>
    id && mediaType.startsWith("image/") ? [id] : [],
  );
}

export async function submitPublication(
  userId: string, gameId: string, versionId: string, metadata: z.infer<typeof publicationMetadata>,
  editingPublished = false,
) {
  const boss = await getBoss();
  return db.transaction(async (tx) => {
    const [game] = await tx.select({ revision: games.publicationRevision, visibility: games.visibility, currentVersion: games.currentPublishedVersionId })
      .from(games).where(and(eq(games.id, gameId), eq(games.ownerId, userId))).for("update");
    if (!game || game.visibility === "restricted") return false;
    if (editingPublished && (game.visibility !== "published" || game.currentVersion !== versionId)) return false;
    const [version] = await tx.select({ resources: gameVersions.resourceIndex }).from(gameVersions)
      .where(and(eq(gameVersions.id, versionId), eq(gameVersions.gameId, gameId)));
    if (!version || (metadata.coverAssetId && !coverOptions(version.resources).includes(metadata.coverAssetId))) return false;
    const revision = game.revision + 1;
    await tx.update(games).set({ publicationRevision: revision }).where(eq(games.id, gameId));
    await tx.update(publicationRequests).set({ status: "superseded" }).where(and(
      eq(publicationRequests.gameId, gameId), inArray(publicationRequests.status, ["pending", "checking", "needs_review"]),
    ));
    const [request] = await tx.insert(publicationRequests).values({
      gameId, versionId, submittedBy: userId, metadataSnapshot: metadata, publicationRevision: revision,
    }).returning({ id: publicationRequests.id });
    const job = await boss.send(publicationQueue, { requestId: request.id }, {
      id: request.id, retryLimit: 3, retryDelay: 15, retryBackoff: true, db: fromDrizzle(tx, sql),
    });
    if (!job) throw new Error("Publication queue did not accept the request.");
    return true;
  });
}

export async function withdrawPublication(userId: string, gameId: string) {
  return db.transaction(async (tx) => {
    const [changed] = await tx.update(games).set({
      visibility: "withdrawn",
      publicationRevision: sql`${games.publicationRevision} + 1`,
    }).where(and(eq(games.id, gameId), eq(games.ownerId, userId), eq(games.visibility, "published")))
      .returning({ id: games.id });
    if (!changed) return false;
    await tx.update(publicationRequests).set({ status: "superseded", reviewedAt: new Date() }).where(and(
      eq(publicationRequests.gameId, gameId), inArray(publicationRequests.status, ["pending", "checking", "needs_review"]),
    ));
    return true;
  });
}
