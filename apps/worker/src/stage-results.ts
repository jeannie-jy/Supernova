import type { Pool } from "pg";
import type { GenerationStage } from "@supernova/shared";
import type { z } from "zod";
import { withTransaction } from "./generation-lease.js";
import { frozenGameplay } from "./frozen-gameplay.js";

function stageKey(stage: GenerationStage, revision: number) {
  return revision ? stage + ":" + revision : stage;
}

export async function readStageResult<T>(pool: Pool, attemptId: string, stage: GenerationStage, schema: z.ZodType<T>, revision = 0,
  expectedGameplay = frozenGameplay.getStore()?.sha256) {
  const { rows: [row] } = await pool.query<{ result: unknown }>(
    "select result from generation_stage_results where attempt_id = $1 and stage = $2", [attemptId, stageKey(stage, revision)],
  );
  if (!row) return undefined;
  if (!row.result || typeof row.result !== "object") return schema.parse(row.result);
  const { gameplaySha256, ...result } = row.result as Record<string, unknown>;
  if (gameplaySha256 !== expectedGameplay) throw new Error("Stage result gameplay digest does not match.");
  return schema.parse(result);
}

export async function saveStageResult(pool: Pool, attemptId: string, leaseGeneration: number, stage: GenerationStage, result: object, revision = 0) {
  await withTransaction(pool, async (tx) => {
    const guard = await tx.query(`
      select id from generation_attempts where id = $1 and lease_generation = $2
      and status = 'running' and lease_expires_at > now() for update
    `, [attemptId, leaseGeneration]);
    if (!guard.rowCount) throw new Error("Generation lease expired.");
    const gameplaySha256 = frozenGameplay.getStore()?.sha256;
    await tx.query(`
      insert into generation_stage_results (attempt_id, stage, result)
      values ($1, $2, $3) on conflict (attempt_id, stage) do nothing
    `, [attemptId, stageKey(stage, revision), { ...result, gameplaySha256 }]);
  });
}
