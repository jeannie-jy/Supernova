import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { draftReviewEvidence, gameplayInputSchema } from "@supernova/shared";
import { fromDrizzle } from "pg-boss";
import { z } from "zod";
import { db } from "../db";
import { gameReports, gameplayAnalyses, games, generationAttempts, generationTasks, inputReviews, moderationActions, publicationRequests, uploads } from "../db/schema";
import { generationQueue, publicationQueue } from "../generation/queue";
import { getBoss, retryGeneration } from "../generation/submit";
import { enqueueAnalysis } from "../generation/gameplay-analysis";

export const governanceInput = z.object({
  action: z.enum(["close_report", "restrict", "restore", "approve_input", "reject_input", "approve_publication", "reject_publication", "retry_task"]),
  id: z.uuid(),
  reason: z.string().trim().min(1).max(500),
});

export async function governanceQueues(closed: boolean) {
  return Promise.all([
    db.select({
      id: gameReports.id, gameId: gameReports.gameId, versionId: gameReports.versionId, reason: gameReports.reason,
      description: gameReports.description, closedAt: gameReports.closedAt, createdAt: gameReports.createdAt,
      title: sql<string | null>`${games.publishedMetadata}->>'title'`,
    }).from(gameReports).innerJoin(games, eq(gameReports.gameId, games.id))
      .where(closed ? sql`${gameReports.closedAt} is not null` : isNull(gameReports.closedAt))
      .orderBy(desc(gameReports.createdAt)).limit(50),
    db.select().from(inputReviews).where(eq(inputReviews.decision, "needs_review")).orderBy(desc(inputReviews.createdAt)).limit(50),
    db.select().from(publicationRequests).where(or(eq(publicationRequests.status, "needs_review"),
      and(eq(publicationRequests.status, "rejected"), inArray(publicationRequests.reviewReason,
        ["版本资料或清单校验失败。", "游戏包资源校验失败。", "封面素材不可用。", "游戏版本的测试证据校验失败。"]))))
      .orderBy(desc(publicationRequests.createdAt)).limit(50),
    db.select({ taskId: generationTasks.id, gameId: generationTasks.gameId, failure: generationAttempts.failureCode })
      .from(generationTasks).innerJoin(generationAttempts, and(eq(generationAttempts.taskId, generationTasks.id), eq(generationAttempts.status, "failed")))
      .where(and(eq(generationTasks.status, "failed"), sql`${generationAttempts.attemptNo} = (
        select max(a.attempt_no) from generation_attempts a where a.task_id=${generationTasks.id}
      )`)).orderBy(desc(generationTasks.createdAt)).limit(50),
    db.select({ id: games.id }).from(games).where(eq(games.visibility, "restricted")).limit(50),
    db.select({ action: moderationActions.action, targetId: moderationActions.targetId,
      reason: moderationActions.reason, createdAt: moderationActions.createdAt,
    }).from(moderationActions).orderBy(desc(moderationActions.createdAt)).limit(30),
    db.select({
      id: gameplayAnalyses.id, createdAt: gameplayAnalyses.createdAt,
      summary: sql<string>`left(${gameplayAnalyses.input}->>'idea', 120)`,
      attachmentCount: sql<number>`jsonb_array_length(${gameplayAnalyses.input}->'attachments')`,
      evidence: gameplayAnalyses.reviewEvidence,
    }).from(gameplayAnalyses).where(eq(gameplayAnalyses.status, "needs_review"))
      .orderBy(desc(gameplayAnalyses.createdAt)).limit(50),
  ]);
}

export async function draftReviewDetails(id: string) {
  const [draft] = await db.select({
    userId: gameplayAnalyses.userId, input: gameplayAnalyses.input, evidence: gameplayAnalyses.reviewEvidence,
  }).from(gameplayAnalyses).where(and(eq(gameplayAnalyses.id, id), eq(gameplayAnalyses.status, "needs_review")));
  const input = gameplayInputSchema.safeParse(draft?.input).data;
  if (!draft || !input) return undefined;
  const files = input.attachments.length ? await db.select({
    id: uploads.id, filename: uploads.filename, mediaType: uploads.mediaType,
    byteSize: uploads.byteSize, sha256: uploads.sha256, objectKey: uploads.objectKey,
  }).from(uploads).where(and(eq(uploads.userId, draft.userId), eq(uploads.status, "ready"),
    inArray(uploads.id, input.attachments.map(({ id }) => id)))) : [];
  const byId = new Map(files.map((file) => [file.id, file]));
  return {
    idea: input.idea,
    evidence: draftReviewEvidence.safeParse(draft.evidence).data ?? [],
    attachments: input.attachments.map(({ id, purpose }) => ({ id, purpose, file: byId.get(id) })),
  };
}

export async function moderate(adminId: string, { action, id, reason }: z.infer<typeof governanceInput>) {
  if (action === "retry_task") {
    await retryGenerationForAdmin(adminId, id, reason);
    return;
  }
  const boss = action.endsWith("_input") || action.endsWith("_publication") ? await getBoss() : undefined;
  await db.transaction(async (tx) => {
    const audit = (before: string, after: string) => tx.insert(moderationActions)
      .values({ adminId, targetId: id, reason, action, before, after });

    if (action === "close_report") {
      const changed = await tx.update(gameReports).set({ closedAt: new Date() })
        .where(and(eq(gameReports.id, id), isNull(gameReports.closedAt))).returning({ id: gameReports.id });
      if (changed.length) await audit("open", "closed");
    } else if (action === "restrict" || action === "restore") {
      const [game] = await tx.select({ visibility: games.visibility }).from(games).where(eq(games.id, id)).for("update");
      if (!game || (action === "restrict") === (game.visibility === "restricted")) return;
      const visibility = action === "restrict" ? "restricted" : "withdrawn";
      await tx.update(games).set({ visibility, publicationRevision: sql`${games.publicationRevision}+1` }).where(eq(games.id, id));
      await tx.update(publicationRequests).set({ status: "superseded", reviewedAt: new Date() })
        .where(and(eq(publicationRequests.gameId, id), inArray(publicationRequests.status, ["pending", "checking", "needs_review"])));
      await audit(game.visibility, visibility);
    } else if (action === "approve_input" || action === "reject_input") {
      const decision = action === "approve_input" ? "allowed" : "rejected";
      const analyses = await tx.update(gameplayAnalyses).set({
        status: decision === "allowed" ? "pending" : "rejected", reviewedAt: new Date(),
        rejectionReason: decision === "rejected" ? reason : null,
      }).where(and(eq(gameplayAnalyses.id, id), eq(gameplayAnalyses.status, "needs_review"))).returning({ id: gameplayAnalyses.id });
      if (analyses.length) {
        if (decision === "allowed") await enqueueAnalysis(boss!, tx, id);
        await audit("needs_review", decision);
        return;
      }
      const changed = await tx.update(inputReviews).set({ decision, reasonCode: "human_review", resolvedAt: new Date() })
        .where(and(eq(inputReviews.attemptId, id), eq(inputReviews.decision, "needs_review"))).returning({ id: inputReviews.attemptId });
      if (!changed.length) return;
      const job = await boss!.send(generationQueue, { attemptId: id }, { retryLimit: 3, retryDelay: 15, retryBackoff: true, db: fromDrizzle(tx, sql) });
      if (!job) throw new Error("Input review job could not be queued.");
      await audit("needs_review", decision);
    } else {
      const locked = await tx.execute(sql`
        select p.id from publication_requests p join games g on g.id=p.game_id
        where p.id=${id} and p.status='needs_review' and g.visibility <> 'restricted'
          and g.publication_revision=p.publication_revision for update of g
      `);
      if (!locked.rowCount) return;
      const claimed = await tx.update(publicationRequests).set({ status: "checking" })
        .where(and(eq(publicationRequests.id, id), eq(publicationRequests.status, "needs_review"))).returning({ id: publicationRequests.id });
      if (!claimed.length) return;
      const decision = action === "approve_publication" ? "approved" : "rejected";
      const job = await boss!.send(publicationQueue, { requestId: id, decision }, { retryLimit: 3, retryDelay: 15, retryBackoff: true, db: fromDrizzle(tx, sql) });
      if (!job) throw new Error("Publication decision could not be queued.");
      await audit("needs_review", decision);
    }
  });
}

async function retryGenerationForAdmin(adminId: string, id: string, reason: string) {
  const [task] = await db.select({ userId: generationTasks.submittedBy }).from(generationTasks).where(eq(generationTasks.id, id));
  if (!task) return;
  await retryGeneration(task.userId, id, { adminId, reason });
}
