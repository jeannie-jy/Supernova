import { and, desc, eq, sql } from "drizzle-orm";
import { generationErrors, generationEventLabels, generationSnapshotSchema, generationStages } from "@supernova/shared";
import { z } from "zod";
import { db } from "../db";
import { agentEvents, games, gameVersions, generationAttempts, generationStageResults, generationStatus, generationTasks } from "../db/schema";

export const historyStatus = z.enum(generationStatus.enumValues);
const metadata = z.object({ title: z.string().trim().min(1).optional() });
const pageSize = 25;

export async function generationHistory(userId: string, filters: {
  gameId?: string;
  status?: z.infer<typeof historyStatus>;
  taskId?: string;
  page: number;
}) {
  const ownsTask = and(eq(generationTasks.submittedBy, userId), eq(games.ownerId, userId));
  const matches = and(
    ownsTask,
    filters.gameId ? eq(generationTasks.gameId, filters.gameId) : undefined,
    filters.status ? eq(generationTasks.status, filters.status) : undefined,
  );
  return db.transaction(async (tx) => {
    const works = await tx.selectDistinct({ id: games.id, metadata: games.publishedMetadata })
        .from(generationTasks).innerJoin(games, eq(generationTasks.gameId, games.id))
        .where(ownsTask).orderBy(desc(games.id));
    const rows = await tx.select({
        id: generationTasks.id, gameId: generationTasks.gameId, status: generationTasks.status,
        createdAt: generationTasks.createdAt,
      }).from(generationTasks).innerJoin(games, eq(generationTasks.gameId, games.id))
        .where(matches).orderBy(desc(generationTasks.createdAt), desc(generationTasks.id))
        .limit(pageSize + 1).offset((filters.page - 1) * pageSize);
    const selected = filters.taskId ? await tx.select({
        id: generationTasks.id, gameId: generationTasks.gameId,
        status: generationTasks.status, input: generationTasks.inputSnapshot,
      }).from(generationTasks).innerJoin(games, eq(generationTasks.gameId, games.id))
        .where(and(matches, eq(generationTasks.id, filters.taskId))).limit(1) : [];
    const task = selected[0];
    const snapshot = generationSnapshotSchema.safeParse(task?.input).data;
    const attempts = task ? await tx.select({
      id: generationAttempts.id, number: generationAttempts.attemptNo, status: generationAttempts.status,
      stage: generationAttempts.stage, failureCode: generationAttempts.failureCode,
      startedAt: generationAttempts.startedAt, finishedAt: generationAttempts.finishedAt,
      versionId: gameVersions.id, versionNo: gameVersions.versionNo,
    }).from(generationAttempts).leftJoin(gameVersions, eq(generationAttempts.id, gameVersions.attemptId))
      .where(eq(generationAttempts.taskId, task.id)).orderBy(desc(generationAttempts.attemptNo)) : [];
    const failedChecks = task ? await tx.select({
      attemptId: generationStageResults.attemptId,
      ruleId: sql<string | null>`${generationStageResults.result}->'result'->>'ruleId'`,
    }).from(generationStageResults).innerJoin(generationAttempts, eq(generationAttempts.id, generationStageResults.attemptId))
      .where(and(eq(generationAttempts.taskId, task.id), sql`${generationStageResults.stage} in ('test_game','test_game:1','test_game:2')`)) : [];
    const ruleIds = new Set(snapshot?.gameplay && [...snapshot.gameplay.spec.rules.map(({ id }) => id), snapshot.gameplay.spec.ending.id]);
    const recent = tx.select({ seq: agentEvents.seq, stage: agentEvents.stage, kind: agentEvents.kind,
      failureCode: agentEvents.failureCode }).from(agentEvents)
      .where(eq(agentEvents.attemptId, generationAttempts.id)).orderBy(desc(agentEvents.seq)).limit(10).as("recent");
    const events = task ? await tx.select({ attemptId: generationAttempts.id, seq: recent.seq,
      stage: recent.stage, kind: recent.kind, failureCode: recent.failureCode }).from(generationAttempts)
      .innerJoinLateral(recent, sql`true`).where(eq(generationAttempts.taskId, task.id))
      .orderBy(desc(generationAttempts.attemptNo), recent.seq) : [];
    const safeEvents = events.flatMap(({ attemptId, seq, stage, kind, failureCode }) =>
      Object.hasOwn(generationStages, stage) && Object.hasOwn(generationEventLabels, kind) ? [{
        attemptId, seq,
        stage: generationStages[stage as keyof typeof generationStages],
        kind: generationEventLabels[kind as keyof typeof generationEventLabels],
        summary: failureCode && Object.hasOwn(generationErrors, failureCode)
          ? generationErrors[failureCode as keyof typeof generationErrors] : undefined,
      }] : []);
    return {
      works: works.map((work) => ({
        id: work.id, title: metadata.safeParse(work.metadata).data?.title ?? `草稿 ${work.id.slice(0, 8)}`,
      })),
      tasks: rows.slice(0, pageSize),
      hasNext: rows.length > pageSize,
      detail: task ? { id: task.id, gameId: task.gameId, snapshot,
        attempts: attempts.map((attempt) => ({
          ...attempt, events: safeEvents.filter((event) => event.attemptId === attempt.id),
          failedRules: [...new Set(failedChecks.flatMap(({ attemptId, ruleId }) =>
            attemptId === attempt.id && ruleId && ruleIds.has(ruleId) ? [ruleId] : []))],
        })),
      } : undefined,
    };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}
