import { AsyncLocalStorage } from "node:async_hooks";
import type { Pool } from "pg";
import { GenerationFailure } from "./generation-failure.js";

export const modelContext = new AsyncLocalStorage<{
  attemptId: string;
  leaseGeneration: number;
}>();

export function budgetedModelFetch(pool: Pool): typeof fetch {
  return async (input, init) => {
    const current = modelContext.getStore();
    if (!current) throw new Error("Model request requires a generation attempt.");
    const limit = Number(process.env.GENERATION_MODEL_CALL_LIMIT ?? 120);
    const maximum = Number.isSafeInteger(limit) && limit > 0 ? limit : 120;
    const result = await pool.query(`
      update generation_attempts set model_calls = model_calls + 1
      where id = $1 and lease_generation = $2 and status = 'running'
        and lease_expires_at > now() and model_calls < $3
    `, [current.attemptId, current.leaseGeneration, maximum]);
    if (!result.rowCount) throw new GenerationFailure("quota_exceeded");
    return fetch(input, init);
  };
}
