import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { customGamePlanSchema, generationModeSchema } from "@supernova/shared";
import { z } from "zod";
import { db } from "../db";
import { games, gameVersions, generationStageResults, uploads, users } from "../db/schema";

const publicSource = z.object({
  title: z.string().min(1).max(80),
  description: z.string().max(800),
  instructions: z.string().max(500),
  allowRemix: z.literal(true),
});
const reusableImages = z.array(z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
  path: z.string().regex(/^assets\/(?:[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\/)*[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  bytes: z.int().positive().max(10 * 1024 * 1024),
  mediaType: z.enum(["image/png", "image/jpeg", "image/webp"]),
}));
const sourceLabels = z.object({ gameId: z.uuid(), title: z.string(), author: z.string() });
const draftInput = z.object({
  idea: z.string(),
  mode: generationModeSchema.default("preset"),
  attachments: z.array(z.object({ id: z.uuid(), name: z.string(), purpose: z.string() })),
});
const remixSeed = z.object({ attribution: sourceLabels, draft: draftInput });

export async function createRemix(userId: string, gameId: string, versionId: string) {
  return db.transaction(async (tx) => {
    const [source] = await tx.select({
      metadata: games.publishedMetadata, author: users.displayName, resources: gameVersions.resourceIndex,
      mode: gameVersions.generationMode, plan: generationStageResults.result,
    }).from(games).innerJoin(users, eq(users.id, games.ownerId)).innerJoin(gameVersions, and(
      eq(gameVersions.gameId, games.id), eq(gameVersions.id, games.currentPublishedVersionId),
    )).leftJoin(generationStageResults, and(eq(generationStageResults.attemptId, gameVersions.attemptId),
      eq(generationStageResults.stage, "plan_game")))
      .where(and(eq(games.id, gameId), eq(games.visibility, "published"), eq(gameVersions.id, versionId)))
      .for("share", { of: games });
    const metadata = publicSource.safeParse(source?.metadata).data;
    if (!source || !metadata) return undefined;
    const plan = source.mode === "custom" ? z.object({ plan: customGamePlanSchema }).safeParse(source.plan).data?.plan : undefined;
    if (source.mode === "custom" && (!plan || plan.unsupportedReason)) return undefined;

    const resources = Array.isArray(source.resources) ? source.resources : [];
    const images = resources.flatMap((resource) => reusableImages.safeParse([resource]).data ?? []).slice(0, 3);
    const filenames = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
    const attachments = images.length === 0 ? [] : await tx.insert(uploads).values(images.map((image) => ({
      id: randomUUID(), userId, filename: image.id + "." + filenames[image.mediaType], mediaType: image.mediaType,
      byteSize: image.bytes, sha256: image.sha256, status: "ready" as const,
      objectKey: `games/${gameId}/versions/${versionId}/${image.path}`, expiresAt: new Date(),
    }))).returning({ id: uploads.id, name: uploads.filename });
    const seed = {
      attribution: { gameId, title: metadata.title, author: source.author },
      draft: {
        mode: source.mode,
        idea: [
          `Remix《${metadata.title}》`, metadata.description, metadata.instructions,
          ...(plan ? [
            `胜利条件 · ${plan.winCondition}`, `失败条件 · ${plan.loseCondition}`,
            ...plan.rules.map(({ trigger, transition }) => `${trigger} → ${transition}`),
          ] : []),
        ].join("\n\n").slice(0, 4000),
        attachments: attachments.map((attachment) => ({ ...attachment, purpose: "原作公开素材参考" })),
      },
    };
    const [draft] = await tx.insert(games).values({
      ownerId: userId, sourceVersionId: versionId, remixSeed: seed,
    }).returning({ id: games.id });
    return draft.id;
  });
}

export async function remixDraft(userId: string, gameId: string) {
  const [game] = await db.select({ seed: games.remixSeed }).from(games).where(and(
    eq(games.id, gameId), eq(games.ownerId, userId), sql`${games.visibility} <> 'restricted'`,
  ));
  return remixSeed.safeParse(game?.seed).data;
}

export function remixAttribution(seed: unknown) {
  return remixSeed.safeParse(seed).data?.attribution;
}
