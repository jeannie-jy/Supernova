import { and, count, eq, gte, lt, sql, sum } from "drizzle-orm";
import { db } from "../db";
import { agentUsage, games, generationAttempts, generationTasks } from "../db/schema";

const totals = {
  category: agentUsage.category,
  currency: agentUsage.currency,
  calls: count(),
  unknownCalls: count(sql`case when ${agentUsage.estimatedNanodollars} is null then 1 end`),
  estimatedNanodollars: sum(agentUsage.estimatedNanodollars),
};
const mode = sql<"preset" | "custom">`coalesce(${generationTasks.inputSnapshot}->>'mode', 'preset')`;

export function generationTaskCost(userId: string, taskId: string) {
  return db.select(totals).from(agentUsage)
    .innerJoin(generationAttempts, eq(agentUsage.attemptId, generationAttempts.id))
    .innerJoin(generationTasks, eq(generationAttempts.taskId, generationTasks.id))
    .innerJoin(games, eq(games.id, generationTasks.gameId))
    .where(and(eq(generationTasks.id, taskId), eq(generationTasks.submittedBy, userId), eq(games.ownerId, userId)))
    .groupBy(agentUsage.category, agentUsage.currency).orderBy(agentUsage.category, agentUsage.currency);
}

export function generationCostTotals(from: Date, to: Date) {
  return db.select({ ...totals, mode, model: agentUsage.model, stage: agentUsage.stage,
    attempt: generationAttempts.attemptNo, taskId: generationAttempts.taskId }).from(agentUsage)
    .innerJoin(generationAttempts, eq(agentUsage.attemptId, generationAttempts.id))
    .innerJoin(generationTasks, eq(generationAttempts.taskId, generationTasks.id))
    .where(and(gte(agentUsage.createdAt, from), lt(agentUsage.createdAt, to)))
    .groupBy(mode, agentUsage.category, agentUsage.currency, agentUsage.model, agentUsage.stage,
      generationAttempts.attemptNo, generationAttempts.taskId);
}
