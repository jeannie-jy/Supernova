import { and, count, desc, eq, gte, inArray, ne, sql } from "drizzle-orm";
import { fromDrizzle, type PgBoss } from "pg-boss";
import { z } from "zod";
import { gameplayInputSchema, generationSnapshotSchema, protocolForMode } from "@supernova/shared";
import { db } from "../db";
import { gameplayAnalyses, games, generationAttempts, generationTasks, inputReviews, moderationActions, users } from "../db/schema";
import { createGenerationBoss, generationQueue } from "./queue";
import { customGenerationAllowed } from "./custom-access";
import { confirmGameplayAnalysis } from "./gameplay-analysis";

export const generationInputSchema = gameplayInputSchema.strict().extend({
  idempotencyKey: z.uuid(),
  analysisId: z.uuid(),
});

function configuredLimit(value: string | undefined, fallback: number) {
  const limit = Number(value);
  return Number.isSafeInteger(limit) && limit > 0 ? limit : fallback;
}

const isCustom = sql`${generationTasks.inputSnapshot}->>'mode' = 'custom'`;
const customLimits = () => ({
  daily: configuredLimit(process.env.CUSTOM_GENERATION_DAILY_LIMIT, 3),
  concurrent: configuredLimit(process.env.CUSTOM_GENERATION_CONCURRENT_LIMIT, 1),
});

export async function retryGeneration(userId: string, taskId: string, audit?: { adminId: string; reason: string }) {
  const boss = await getBoss();
  return db.transaction(async (tx) => {
    await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("update");
    const [task] = await tx.select({ input: generationTasks.inputSnapshot }).from(generationTasks)
      .innerJoin(games, eq(games.id, generationTasks.gameId))
      .where(and(eq(generationTasks.id, taskId), eq(generationTasks.submittedBy, userId),
        eq(games.ownerId, userId), ne(games.visibility, "restricted")));
    if (!task) return { error: "task_not_found" } as const;
    const snapshot = generationSnapshotSchema.safeParse(task.input);
    if (!snapshot.success) return { error: "not_retryable" } as const;
    if (snapshot.data.mode === "custom" && !customGenerationAllowed(userId)) {
      return { error: "custom_generation_unavailable" } as const;
    }
    const [latest] = await tx.select().from(generationAttempts).where(eq(generationAttempts.taskId, taskId))
      .orderBy(desc(generationAttempts.attemptNo)).limit(1).for("update");
    if (latest?.status === "pending" || latest?.status === "running") return { attemptId: latest.id };
    if (latest?.status !== "failed" || !["temporarily_unavailable", "internal_error", "invalid_test_cases"].includes(latest.failureCode ?? "")) {
      return { error: "not_retryable" } as const;
    }
    const [active] = await tx.select({ total: count(), custom: count(sql`case when ${isCustom} then 1 end`) }).from(generationTasks).where(and(
      eq(generationTasks.submittedBy, userId), inArray(generationTasks.status, ["pending", "running"]),
    ));
    if (active.total >= generationLimits().concurrent ||
      (snapshot.data.mode === "custom" && active.custom >= customLimits().concurrent)) return { error: "concurrent_limit" } as const;

    const [attempt] = await tx.insert(generationAttempts).values({
      taskId, attemptNo: latest.attemptNo + 1,
    }).returning({ id: generationAttempts.id });
    if (snapshot.data.gameplay) await tx.insert(inputReviews).values({
      attemptId: attempt.id, decision: "allowed", reasonCode: "gameplay_analysis",
    });
    await tx.update(generationTasks).set({ status: "pending" }).where(eq(generationTasks.id, taskId));
    const jobId = await boss.send(generationQueue, { attemptId: attempt.id }, {
      id: attempt.id, db: fromDrizzle(tx, sql), retryLimit: 3, retryDelay: 15, retryBackoff: true,
    });
    if (!jobId) throw new Error("Generation queue did not accept the attempt.");
    if (audit) await tx.insert(moderationActions).values({
      ...audit, action: "retry_task", targetId: taskId, before: "failed", after: "pending",
    });
    return { attemptId: attempt.id };
  });
}

export function generationLimits() {
  return {
    daily: configuredLimit(process.env.GENERATION_DAILY_LIMIT, 10),
    concurrent: configuredLimit(process.env.GENERATION_CONCURRENT_LIMIT, 2),
  };
}

let bossConnection: Promise<PgBoss> | undefined;
export function getBoss() {
  if (!bossConnection) {
    const boss = createGenerationBoss();
    bossConnection = boss.start().catch(async (error) => {
      await boss.stop();
      bossConnection = undefined;
      throw error;
    });
  }
  return bossConnection;
}

export async function submitGeneration(
  userId: string, input: z.infer<typeof generationInputSchema>, gameId?: string,
) {
  const { idempotencyKey, analysisId, ...draft } = input;
  const boss = await getBoss();
  const { daily, concurrent } = generationLimits();
  const midnight = new Date();
  midnight.setUTCHours(0, 0, 0, 0);
  const nextDay = new Date(midnight);
  nextDay.setUTCDate(nextDay.getUTCDate() + 1);

  return db.transaction(async (tx) => {
    await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("update");
    const [previous] = await tx.select({
      taskId: generationTasks.id,
      gameId: generationTasks.gameId,
      input: generationTasks.inputSnapshot,
      attemptId: generationAttempts.id,
    }).from(generationTasks).innerJoin(generationAttempts, and(
      eq(generationAttempts.taskId, generationTasks.id), eq(generationAttempts.attemptNo, 1),
    )).where(and(eq(generationTasks.submittedBy, userId), eq(generationTasks.idempotencyKey, idempotencyKey)));
    if (previous) {
      const original = generationSnapshotSchema.safeParse(previous.input);
      if (!original.success || original.data.gameplay?.analysisId !== analysisId ||
          original.data.idea !== draft.idea || JSON.stringify(original.data.attachments) !== JSON.stringify(draft.attachments) ||
          (gameId && previous.gameId !== gameId)) return { error: "idempotency_conflict" } as const;
      return { taskId: previous.taskId, gameId: previous.gameId, attemptId: previous.attemptId };
    }
    const confirmed = await confirmGameplayAnalysis(tx, userId, analysisId, draft, gameId);
    if (confirmed.error) return { error: confirmed.error } as const;
    const { gameplay, mode } = confirmed;
    if (confirmed.taskId) {
      const [existing] = await tx.select({ taskId: generationTasks.id, gameId: generationTasks.gameId, attemptId: generationAttempts.id })
        .from(generationTasks).innerJoin(generationAttempts, and(eq(generationAttempts.taskId, generationTasks.id),
          eq(generationAttempts.attemptNo, 1))).where(eq(generationTasks.id, confirmed.taskId));
      return existing;
    }
    const snapshot = { ...draft, mode, gameplay, protocolVersion: protocolForMode(mode) };

    const [usage] = await tx.select({
      daily: count(sql`case when ${generationTasks.createdAt} >= ${midnight.toISOString()}::timestamptz then 1 end`),
      active: count(sql`case when ${generationTasks.status} in ('pending', 'running') then 1 end`),
      customDaily: count(sql`case when ${isCustom} and ${generationTasks.createdAt} >= ${midnight.toISOString()}::timestamptz then 1 end`),
      customActive: count(sql`case when ${isCustom} and ${generationTasks.status} in ('pending', 'running') then 1 end`),
    }).from(generationTasks).where(and(eq(generationTasks.submittedBy, userId), sql`(
      ${gte(generationTasks.createdAt, midnight)} or ${inArray(generationTasks.status, ["pending", "running"])}
    )`));
    if (usage.daily >= daily || (mode === "custom" && usage.customDaily >= customLimits().daily)) {
      return { error: "daily_limit", retryAt: nextDay.toISOString() } as const;
    }
    if (usage.active >= concurrent || (mode === "custom" && usage.customActive >= customLimits().concurrent)) {
      return { error: "concurrent_limit" } as const;
    }

    let targetId = gameId;
    if (targetId) {
      const [owned] = await tx.select({ id: games.id }).from(games).where(and(
        eq(games.id, targetId), eq(games.ownerId, userId), sql`${games.visibility} <> 'restricted'`,
      )).for("share");
      if (!owned) return { error: "game_unavailable" } as const;
    } else {
      const [draft] = await tx.insert(games).values({ ownerId: userId }).returning({ id: games.id });
      targetId = draft.id;
    }

    const [task] = await tx.insert(generationTasks).values({
      gameId: targetId, submittedBy: userId, idempotencyKey, inputSnapshot: snapshot,
    }).returning({ id: generationTasks.id });
    const [attempt] = await tx.insert(generationAttempts).values({
      taskId: task.id, attemptNo: 1,
    }).returning({ id: generationAttempts.id });
    await tx.update(gameplayAnalyses).set({ taskId: task.id }).where(eq(gameplayAnalyses.id, analysisId));
    await tx.insert(inputReviews).values({ attemptId: attempt.id, decision: "allowed", reasonCode: "gameplay_analysis" });
    const jobId = await boss.send(generationQueue, { attemptId: attempt.id }, {
      id: attempt.id, db: fromDrizzle(tx, sql), retryLimit: 3, retryDelay: 15, retryBackoff: true,
    });
    if (!jobId) throw new Error("Generation queue did not accept the attempt.");
    return { taskId: task.id, attemptId: attempt.id, gameId: targetId };
  });
}
