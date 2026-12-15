import { and, count, eq, gte, lt, sql, sum } from "drizzle-orm";
import { db } from "../db";
import { agentUsage, gameplayAnalyses, games, generationAttempts, generationTasks } from "../db/schema";
import { gameplaySpecSchema, matchGameplayPreset } from "@supernova/shared";

const totals = {
  category: agentUsage.category,
  currency: agentUsage.currency,
  calls: count(),
  unknownCalls: count(sql`case when ${agentUsage.estimatedNanodollars} is null then 1 end`),
  estimatedNanodollars: sum(agentUsage.estimatedNanodollars),
};
const task = sql`coalesce(${generationAttempts.taskId}, ${gameplayAnalyses.taskId})`;
const mode = sql<string | null>`case when ${generationTasks.id} is not null then coalesce(${generationTasks.inputSnapshot}->>'mode', 'preset') end`;

export function generationTaskCost(userId: string, taskId: string) {
  return db.select(totals).from(agentUsage)
    .leftJoin(generationAttempts, eq(agentUsage.attemptId, generationAttempts.id))
    .leftJoin(gameplayAnalyses, eq(agentUsage.analysisId, gameplayAnalyses.id))
    .innerJoin(generationTasks, eq(task, generationTasks.id))
    .innerJoin(games, eq(games.id, generationTasks.gameId))
    .where(and(eq(generationTasks.id, taskId), eq(generationTasks.submittedBy, userId), eq(games.ownerId, userId)))
    .groupBy(agentUsage.category, agentUsage.currency).orderBy(agentUsage.category, agentUsage.currency);
}

export async function generationCostTotals(from: Date, to: Date) {
  const rows = await db.select({ ...totals, mode, model: agentUsage.model, stage: agentUsage.stage,
    attempt: generationAttempts.attemptNo, taskId: generationTasks.id,
    analysisId: gameplayAnalyses.id, spec: gameplayAnalyses.spec, pricingVersion: agentUsage.pricingVersion,
  }).from(agentUsage)
    .leftJoin(generationAttempts, eq(agentUsage.attemptId, generationAttempts.id))
    .leftJoin(gameplayAnalyses, eq(agentUsage.analysisId, gameplayAnalyses.id))
    .leftJoin(generationTasks, eq(task, generationTasks.id))
    .where(and(gte(agentUsage.createdAt, from), lt(agentUsage.createdAt, to)))
    .groupBy(mode, agentUsage.category, agentUsage.currency, agentUsage.model, agentUsage.stage,
      generationAttempts.attemptNo, generationTasks.id, gameplayAnalyses.id, agentUsage.pricingVersion);
  return rows.map(({ spec, ...row }) => {
    const parsed = gameplaySpecSchema.safeParse(spec);
    return { ...row, mode: row.mode ?? (parsed.success ? matchGameplayPreset(parsed.data).mode : "analysis") };
  });
}
