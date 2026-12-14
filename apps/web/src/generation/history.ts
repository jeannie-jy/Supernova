import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { games, gameVersions, generationAttempts, generationStatus, generationTasks } from "../db/schema";
import { generationInputSchema } from "./submit";

export const historyStatus = z.enum(generationStatus.enumValues);
const metadata = z.object({ title: z.string().trim().min(1).optional() });
const snapshot = generationInputSchema.omit({ idempotencyKey: true });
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
    const attempts = task ? await tx.select({
      id: generationAttempts.id, number: generationAttempts.attemptNo, status: generationAttempts.status,
      stage: generationAttempts.stage, failureCode: generationAttempts.failureCode,
      startedAt: generationAttempts.startedAt, finishedAt: generationAttempts.finishedAt,
      versionId: gameVersions.id, versionNo: gameVersions.versionNo,
    }).from(generationAttempts).leftJoin(gameVersions, eq(generationAttempts.id, gameVersions.attemptId))
      .where(eq(generationAttempts.taskId, task.id)).orderBy(desc(generationAttempts.attemptNo)) : [];
    return {
      works: works.map((work) => ({
        id: work.id, title: metadata.safeParse(work.metadata).data?.title ?? `草稿 ${work.id.slice(0, 8)}`,
      })),
      tasks: rows.slice(0, pageSize),
      hasNext: rows.length > pageSize,
      detail: task ? { id: task.id, gameId: task.gameId, snapshot: snapshot.safeParse(task.input).data, attempts } : undefined,
    };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}
