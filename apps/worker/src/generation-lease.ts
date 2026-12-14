import type { Pool, PoolClient } from "pg";

export const leaseSeconds = 30;
type Claim = { id: string; task_id: string; lease_generation: number };

export async function withTransaction<T>(pool: Pool, run: (tx: PoolClient) => Promise<T>) {
  const tx = await pool.connect();
  try {
    await tx.query("begin");
    const result = await run(tx);
    await tx.query("commit");
    return result;
  } catch (error) {
    await tx.query("rollback");
    throw error;
  } finally {
    tx.release();
  }
}

export async function claimGeneration(pool: Pool, attemptId: string) {
  return withTransaction(pool, async (tx) => {
    const { rows: [claim] } = await tx.query<Claim>(`
      update generation_attempts
      set status = 'running', started_at = coalesce(started_at, now()),
          lease_generation = lease_generation + 1, lease_expires_at = now() + $2 * interval '1 second'
      where id = $1 and (
        status = 'pending' or (status = 'running' and (
          lease_expires_at <= now() or (lease_expires_at is null and exists (
            select 1 from input_reviews
            where attempt_id = $1 and decision <> 'needs_review' and resolved_at is not null
          ))
        ))
      )
      returning id, task_id, lease_generation
    `, [attemptId, leaseSeconds]);
    if (claim) await tx.query("update generation_tasks set status = 'running' where id = $1", [claim.task_id]);
    return claim;
  });
}

export async function pauseGeneration(pool: Pool, claim: Claim) {
  const result = await pool.query(`
    update generation_attempts set lease_expires_at = null
    where id = $1 and lease_generation = $2 and status = 'running' and lease_expires_at > now()
  `, [claim.id, claim.lease_generation]);
  return Boolean(result.rowCount);
}

export async function renewGeneration(pool: Pool, claim: Claim) {
  const result = await pool.query(`
    update generation_attempts set lease_expires_at = now() + $3 * interval '1 second'
    where id = $1 and lease_generation = $2 and status = 'running' and lease_expires_at > now()
  `, [claim.id, claim.lease_generation, leaseSeconds]);
  return Boolean(result.rowCount);
}

export async function finishGeneration(pool: Pool, claim: Claim, status: "succeeded" | "failed", failureCode?: string) {
  return withTransaction(pool, async (tx) => {
    const result = await tx.query(`
      update generation_attempts set status = $3, failure_code = $4, finished_at = now(), lease_expires_at = null
      where id = $1 and lease_generation = $2 and status = 'running' and lease_expires_at > now()
    `, [claim.id, claim.lease_generation, status, failureCode ?? null]);
    if (!result.rowCount) return false;
    await tx.query("update generation_tasks set status = $2 where id = $1", [claim.task_id, status]);
    return true;
  });
}
