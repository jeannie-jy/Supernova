import { createHash } from "node:crypto";
import { and, count, eq, gte, inArray, ne, sql } from "drizzle-orm";
import { fromDrizzle, type PgBoss } from "pg-boss";
import {
  gameplayAnalysisQueue, gameplayInputSchema, gameplaySpecSchema,
  matchGameplayPreset, positiveLimit, presetCapabilityVersion, validateGameplaySources,
} from "@supernova/shared";
import { z } from "zod";
import { db } from "../db";
import { gameplayAnalyses, games, uploads, users } from "../db/schema";
import { customGenerationAllowed } from "./custom-access";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type GameplayInput = z.infer<typeof gameplayInputSchema>;
export const attachmentBindings = z.array(z.strictObject({
  id: z.uuid(),
  kind: z.enum(["document", "image", "video"]),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
}));

export function gameplayDigest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export async function bindGameplayInput(tx: Transaction, userId: string, input: GameplayInput) {
  const ids = input.attachments.map(({ id }) => id);
  const owned = ids.length ? await tx.select({ id: uploads.id, sha256: uploads.sha256, type: uploads.mediaType })
    .from(uploads).where(and(eq(uploads.userId, userId), eq(uploads.status, "ready"), inArray(uploads.id, ids))).for("share") : [];
  if (owned.length !== ids.length) return undefined;
  const byId = new Map(owned.map((item) => [item.id, item]));
  const attachments = attachmentBindings.parse(ids.map((id) => {
    const { sha256, type } = byId.get(id)!;
    return { id, sha256, kind: type.startsWith("image/") ? "image" : type.startsWith("video/") ? "video" : "document" };
  }));
  const digest = gameplayDigest([input.idea, input.attachments.map(({ id, purpose }, index) =>
    [id, purpose, attachments[index].kind, attachments[index].sha256])]);
  return { attachments, digest };
}

export async function enqueueAnalysis(boss: PgBoss, tx: Transaction, analysisId: string) {
  const job = await boss.send(gameplayAnalysisQueue, { analysisId }, {
    db: fromDrizzle(tx, sql), retryLimit: 3, retryDelay: 5, retryBackoff: true, expireInSeconds: 300,
  });
  if (!job) throw new Error("Gameplay analysis could not be queued.");
}

export async function startGameplayAnalysis(
  boss: PgBoss, userId: string, targetGameId: string | null, input: GameplayInput,
) {
  return db.transaction(async (tx) => {
    await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("update");
    if (targetGameId) {
      const [game] = await tx.select({ id: games.id }).from(games).where(and(eq(games.id, targetGameId),
        eq(games.ownerId, userId), ne(games.visibility, "restricted"))).for("share");
      if (!game) return { error: "game_unavailable" } as const;
    }
    const binding = await bindGameplayInput(tx, userId, input);
    if (!binding) return { error: "invalid_attachments" } as const;
    await tx.update(gameplayAnalyses).set({ status: "failed", runId: null }).where(and(
      eq(gameplayAnalyses.userId, userId), eq(gameplayAnalyses.status, "pending"),
      sql`coalesce(${gameplayAnalyses.reviewedAt}, ${gameplayAnalyses.createdAt}) < now() - interval '20 minutes'`,
    ));
    const [existing] = await tx.select({ id: gameplayAnalyses.id }).from(gameplayAnalyses).where(and(
      eq(gameplayAnalyses.userId, userId), eq(gameplayAnalyses.inputDigest, binding.digest),
      eq(gameplayAnalyses.capabilityVersion, presetCapabilityVersion),
      sql`${gameplayAnalyses.targetGameId} is not distinct from ${targetGameId}::uuid`,
      sql`${gameplayAnalyses.taskId} is null`, ne(gameplayAnalyses.status, "failed"),
    )).limit(1);
    if (existing) return existing;
    const [usage] = await tx.select({
      recent: count(sql`case when ${gameplayAnalyses.createdAt} >= now() - interval '1 hour' then 1 end`),
      active: count(sql`case when ${gameplayAnalyses.status} = 'pending' then 1 end`),
    }).from(gameplayAnalyses).where(and(eq(gameplayAnalyses.userId, userId),
      sql`(${gte(gameplayAnalyses.createdAt, new Date(Date.now() - 3_600_000))} or ${gameplayAnalyses.status} = 'pending')`));
    if (usage.recent >= positiveLimit(process.env.GAMEPLAY_ANALYSIS_HOURLY_LIMIT, 8) ||
        usage.active >= positiveLimit(process.env.GAMEPLAY_ANALYSIS_CONCURRENT_LIMIT, 2)) {
      return { error: "analysis_limit" } as const;
    }
    const [analysis] = await tx.insert(gameplayAnalyses).values({
      userId, targetGameId, input, attachments: binding.attachments, inputDigest: binding.digest,
      capabilityVersion: presetCapabilityVersion,
    }).returning({ id: gameplayAnalyses.id });
    await enqueueAnalysis(boss, tx, analysis.id);
    return analysis;
  });
}

export async function getGameplayAnalysis(userId: string, id: string) {
  const [row] = await db.select().from(gameplayAnalyses).where(and(eq(gameplayAnalyses.id, id), eq(gameplayAnalyses.userId, userId)));
  if (!row) return undefined;
  const input = gameplayInputSchema.parse(row.input);
  const ids = input.attachments.map(({ id }) => id);
  const files = ids.length ? await db.select({ id: uploads.id, name: uploads.filename }).from(uploads)
    .where(and(eq(uploads.userId, userId), eq(uploads.status, "ready"), inArray(uploads.id, ids))) : [];
  const names = new Map(files.map(({ id, name }) => [id, name]));
  const draft = { idea: input.idea, attachments: input.attachments.map((item) => ({ ...item, name: names.get(item.id) })) };
  const stale = row.status === "pending" && Date.now() - (row.reviewedAt ?? row.createdAt).getTime() > 1_200_000;
  const stage = !row.runId ? "queued" : !row.reviewedAt ? "review" : !row.spec ? "attachments" : "rules";
  const base = {
    id, status: stale ? "failed" : row.status, input: draft, targetGameId: row.targetGameId, taskId: row.taskId,
    rejectionReason: row.status === "rejected" ? row.rejectionReason : null,
    stage: row.status === "pending" && !stale ? stage : null,
    reviewPassed: Boolean(row.reviewedAt) && row.status !== "rejected",
  };
  if (row.capabilityVersion !== presetCapabilityVersion) return { ...base, status: "failed" };
  if (row.status !== "ready") return base;
  const spec = gameplaySpecSchema.parse(row.spec);
  const route = matchGameplayPreset(spec);
  const blocked = route.mode === "custom" && !customGenerationAllowed(userId) ? "custom_generation_unavailable" :
    route.mode === "unsupported" || route.mode === "needs_clarification" ? route.mode : undefined;
  return { ...base, spec, route, blocked };
}

export async function confirmGameplayAnalysis(tx: Transaction, userId: string, id: string, input: GameplayInput, gameId?: string) {
  const [row] = await tx.select().from(gameplayAnalyses)
    .where(and(eq(gameplayAnalyses.id, id), eq(gameplayAnalyses.userId, userId))).for("update");
  if (!row || row.targetGameId !== (gameId ?? null) || row.status !== "ready" ||
      row.capabilityVersion !== presetCapabilityVersion) return { error: "analysis_required" } as const;
  const binding = await bindGameplayInput(tx, userId, input);
  if (!binding || binding.digest !== row.inputDigest) return { error: "analysis_required" } as const;
  const spec = validateGameplaySources(gameplaySpecSchema.parse(row.spec), binding.attachments);
  const sha256 = gameplayDigest(spec);
  if (sha256 !== row.specDigest) return { error: "analysis_required" } as const;
  const route = matchGameplayPreset(spec);
  if (route.mode !== "preset" && route.mode !== "custom") return { error: "analysis_required" } as const;
  if (route.mode === "custom" && !customGenerationAllowed(userId)) return { error: "custom_generation_unavailable" } as const;
  return {
    mode: route.mode, taskId: row.taskId,
    gameplay: { analysisId: id, capabilityVersion: row.capabilityVersion, sha256, preset: route.mode === "preset" ? route.preset : null, spec },
  } as const;
}
