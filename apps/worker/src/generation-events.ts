import { generationErrors, generationEventLabels, generationStages } from "@supernova/shared";
import type { GenerationErrorCode, GenerationEventKind, GenerationStage } from "@supernova/shared";
import type { PoolClient } from "pg";

export async function recordGenerationEvent(
  tx: PoolClient, attemptId: string, leaseGeneration: number,
  event: { stage: GenerationStage; kind: GenerationEventKind; failureCode?: GenerationErrorCode },
) {
  if (!Object.hasOwn(generationStages, event.stage) || !Object.hasOwn(generationEventLabels, event.kind) ||
      (event.failureCode !== undefined && !Object.hasOwn(generationErrors, event.failureCode))) {
    throw new Error("Invalid generation event");
  }
  const result = await tx.query(
    `update generation_attempts set stage = $3
     where id = $1 and lease_generation = $2 and status = 'running' and lease_expires_at > now()`,
    [attemptId, leaseGeneration, event.stage],
  );
  if (!result.rowCount) return false;

  await tx.query(
    `insert into agent_events (attempt_id, seq, stage, kind, failure_code)
     select $1, coalesce(max(seq), 0) + 1, $2, $3, $4 from agent_events where attempt_id = $1`,
    [attemptId, event.stage, event.kind, event.failureCode ?? null],
  );
  return true;
}
