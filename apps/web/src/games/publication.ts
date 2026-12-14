import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { games, gameVersions, generationStageResults, publicationRequests } from "../db/schema";

export const publicationMetadata = z.object({
  title: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(800),
  tags: z.array(z.string().trim().min(1).max(24)).max(8),
  instructions: z.string().trim().min(1).max(500),
  coverAssetId: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/).nullable(),
  allowRemix: z.boolean(),
});

const imageResources = z.array(z.object({ id: z.string().optional(), mediaType: z.string() })).catch([]);
const planned = z.object({ plan: z.object({ title: z.string(), premise: z.string(), mode: z.string() }) });

export async function publicationForm(userId: string, gameId: string, versionId: string) {
  const [version] = await db.select({
    resources: gameVersions.resourceIndex, visibility: games.visibility, plan: generationStageResults.result,
  }).from(gameVersions).innerJoin(games, eq(gameVersions.gameId, games.id)).leftJoin(generationStageResults, and(
    eq(generationStageResults.attemptId, gameVersions.attemptId), eq(generationStageResults.stage, "plan_game"),
  )).where(and(eq(games.id, gameId), eq(gameVersions.id, versionId), eq(games.ownerId, userId)));
  if (!version || version.visibility === "restricted") return undefined;
  const [saved] = await db.select().from(publicationRequests)
    .where(and(eq(publicationRequests.gameId, gameId), eq(publicationRequests.versionId, versionId)))
    .orderBy(desc(publicationRequests.publicationRevision), desc(publicationRequests.id)).limit(1);
  const plan = planned.safeParse(version.plan).data?.plan;
  const covers = coverOptions(version.resources);
  const values = publicationMetadata.safeParse(saved?.metadataSnapshot).data ?? {
    title: plan?.title ?? "未命名作品",
    description: plan?.premise ?? "",
    tags: plan ? [plan.mode === "platformer" ? "平台跳跃" : "休闲"] : [],
    instructions: plan?.mode === "platformer" ? "方向键移动，空格跳跃。" : "使用方向键移动。",
    coverAssetId: covers[0] ?? null,
    allowRemix: false,
  };
  return { values, covers, status: saved?.status, reason: saved?.reviewReason };
}

function coverOptions(index: unknown) {
  return imageResources.parse(index).flatMap(({ id, mediaType }) =>
    id && mediaType.startsWith("image/") ? [id] : [],
  );
}

export async function submitPublication(
  userId: string, gameId: string, versionId: string, metadata: z.infer<typeof publicationMetadata>,
) {
  return db.transaction(async (tx) => {
    const [game] = await tx.select({ revision: games.publicationRevision, visibility: games.visibility })
      .from(games).where(and(eq(games.id, gameId), eq(games.ownerId, userId))).for("update");
    if (!game || game.visibility === "restricted") return false;
    const [version] = await tx.select({ resources: gameVersions.resourceIndex }).from(gameVersions)
      .where(and(eq(gameVersions.id, versionId), eq(gameVersions.gameId, gameId)));
    if (!version || (metadata.coverAssetId && !coverOptions(version.resources).includes(metadata.coverAssetId))) return false;
    const revision = game.revision + 1;
    await tx.update(games).set({ publicationRevision: revision }).where(eq(games.id, gameId));
    await tx.update(publicationRequests).set({ status: "superseded" }).where(and(
      eq(publicationRequests.gameId, gameId), inArray(publicationRequests.status, ["pending", "checking", "needs_review"]),
    ));
    await tx.insert(publicationRequests).values({
      gameId, versionId, submittedBy: userId, metadataSnapshot: metadata, publicationRevision: revision,
    });
    return true;
  });
}
