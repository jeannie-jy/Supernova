import { customGamePlanSchema, generationErrors, generationEventLabels, generationStages } from "@supernova/shared";
import { and, asc, desc, eq, gt } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { agentEvents, games, gameVersions, generationAttempts, generationStageResults, generationTasks, inputReviews } from "../db/schema";

export const progressCursor = z.object({
  attempt: z.uuid(),
  after: z.coerce.number().int().min(0).max(2147483647),
});

export async function latestGenerationTask(userId: string) {
  const [task] = await db.select({ id: generationTasks.id }).from(generationTasks)
    .innerJoin(games, eq(games.id, generationTasks.gameId))
    .where(and(eq(generationTasks.submittedBy, userId), eq(games.ownerId, userId)))
    .orderBy(desc(generationTasks.createdAt), desc(generationTasks.id)).limit(1);
  return task?.id;
}

export async function generationProgress(userId: string, taskId: string, cursor?: z.infer<typeof progressCursor>) {
  return db.transaction(async (tx) => {
    const [attempt] = await tx.select({
      id: generationAttempts.id, number: generationAttempts.attemptNo, status: generationAttempts.status,
      stage: generationAttempts.stage, failureCode: generationAttempts.failureCode, versionId: gameVersions.id,
      gameId: generationTasks.gameId, versionNumber: gameVersions.versionNo,
      publicMetadata: games.publishedMetadata, plan: generationStageResults.result,
      inputReview: inputReviews.decision,
    }).from(generationTasks)
      .innerJoin(games, eq(games.id, generationTasks.gameId))
      .innerJoin(generationAttempts, eq(generationAttempts.taskId, generationTasks.id))
      .leftJoin(gameVersions, eq(gameVersions.attemptId, generationAttempts.id))
      .leftJoin(generationStageResults, and(eq(generationStageResults.attemptId, generationAttempts.id), eq(generationStageResults.stage, "plan_game")))
      .leftJoin(inputReviews, eq(inputReviews.attemptId, generationAttempts.id))
      .where(and(eq(generationTasks.id, taskId), eq(generationTasks.submittedBy, userId), eq(games.ownerId, userId)))
      .orderBy(desc(generationAttempts.attemptNo)).limit(1);
    if (!attempt) return undefined;

    const after = cursor?.attempt === attempt.id ? cursor.after : 0;
    const batch = await tx.select({
      seq: agentEvents.seq, stage: agentEvents.stage, kind: agentEvents.kind,
      failureCode: agentEvents.failureCode, createdAt: agentEvents.createdAt,
    }).from(agentEvents).where(and(eq(agentEvents.attemptId, attempt.id), gt(agentEvents.seq, after)))
      .orderBy(asc(agentEvents.seq)).limit(101);
    const window = batch.slice(0, 100);
    const events = window.filter(({ stage, kind }) =>
      Object.hasOwn(generationStages, stage) && Object.hasOwn(generationEventLabels, kind),
    ).map((event) => ({
      ...event,
      failureCode: safeFailureCode(event.failureCode),
    }));
    const { publicMetadata, plan, ...details } = attempt;
    const title = z.object({ title: z.string().trim().min(1) });
    const custom = z.object({ plan: customGamePlanSchema }).safeParse(plan).data?.plan;
    return {
      attempt: {
        ...details,
        title: z.object({ plan: title }).safeParse(plan).data?.plan.title ?? title.safeParse(publicMetadata).data?.title ?? null,
        planSummary: custom ? {
          title: custom.title, premise: custom.premise, unsupportedReason: custom.unsupportedReason,
          winCondition: custom.winCondition, loseCondition: custom.loseCondition,
        } : null,
        stage: attempt.stage && Object.hasOwn(generationStages, attempt.stage) ? attempt.stage : null,
        failureCode: safeFailureCode(attempt.failureCode),
      },
      events, after: window.at(-1)?.seq ?? after, hasMore: batch.length > window.length,
    };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}
function safeFailureCode(code: string | null) {
  return code && Object.hasOwn(generationErrors, code) ? code : null;
}
