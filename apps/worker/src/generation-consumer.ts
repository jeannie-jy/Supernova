import { PgBoss } from "pg-boss";
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import { Command } from "@langchain/langgraph";
import { generationSnapshotSchema } from "@supernova/shared";
import type { Pool } from "pg";
import { z } from "zod";
import { recordGenerationEvent } from "./generation-events.js";
import { GenerationFailure } from "./generation-failure.js";
import { claimGeneration, finishGeneration, pauseGeneration, renewGeneration, withTransaction } from "./generation-lease.js";
import { generationWorkflow, type WorkflowStage } from "./generation-workflow.js";
import { modelContext } from "./model-budget.js";
import { frozenGameplay, verifiedGameplay } from "./frozen-gameplay.js";

const jobData = z.object({ attemptId: z.uuid() });
const lock = "hashtextextended($1::text, 71241)";
const maxAttemptMs = 8 * 60_000;
const maxCustomAttemptMs = 12 * 60_000;

export async function startGenerationConsumer(
  pool: Pool, boss: PgBoss, execute: WorkflowStage, options: { requireVersion?: boolean } = {},
) {
  const checkpointer = new PostgresSaver(pool, undefined, { schema: "generation_checkpoints" });
  await checkpointer.setup();
  const queue = "game-generation";
  await boss.start();
  await boss.work(queue, { pollingIntervalSeconds: 1, localConcurrency: 2, includeMetadata: true }, async ([job]) => {
    const { attemptId } = jobData.parse(job.data);
    const connection = await pool.connect();
    const controller = new AbortController();
    let locked = false;
    const lostConnection = () => controller.abort();
    connection.on("error", lostConnection);
    try {
      const result = await connection.query(`select pg_try_advisory_lock(${lock}) as locked`, [attemptId]);
      locked = result.rows[0].locked;
      if (!locked) throw new Error("Generation attempt is already held.");
      const claim = await claimGeneration(pool, attemptId);
      if (!claim) {
        const { rows: [attempt] } = await pool.query("select status, lease_expires_at from generation_attempts where id = $1", [attemptId]);
        if (attempt?.status === "running" && attempt.lease_expires_at) throw new Error("Generation lease is active.");
        return;
      }

      const heartbeat = setInterval(() => {
        void renewGeneration(pool, claim).then((renewed) => {
          if (!renewed) controller.abort();
        }, () => controller.abort());
      }, 8_000);
      const { rows: [attempt] } = await pool.query<{ started_at: Date; input_snapshot: unknown }>(
        `select a.started_at, t.input_snapshot from generation_attempts a
          join generation_tasks t on t.id = a.task_id where a.id = $1`, [attemptId],
      );
      const input = generationSnapshotSchema.safeParse(attempt.input_snapshot);
      const attemptBudget = input.success && input.data.protocolVersion === 2 ? maxCustomAttemptMs : maxAttemptMs;
      const remaining = attemptBudget - (Date.now() - attempt.started_at.getTime());
      const deadline = AbortSignal.timeout(Math.max(1, remaining));
      try {
        if (remaining <= 0) throw new GenerationFailure("quota_exceeded");
        if (!input.success || (input.data.gameplay && !verifiedGameplay(input.data.gameplay))) throw new GenerationFailure("invalid_input");
        const graph = generationWorkflow(checkpointer, async (stage, id, signal, context) => {
          const started = await withTransaction(pool, (tx) => recordGenerationEvent(
            tx, id, claim.lease_generation, { stage, kind: "started" },
          ));
          if (!started) throw new Error("Generation lease expired.");
          let decision;
          try {
            decision = await modelContext.run({ attemptId: id, leaseGeneration: claim.lease_generation, stage, protocolVersion: input.data.protocolVersion },
              () => frozenGameplay.run(input.data.gameplay,
                () => execute(stage, id, signal, claim.lease_generation, { ...context, protocolVersion: input.data.protocolVersion })));
          } catch (error) {
            if (error instanceof GenerationFailure) {
              await withTransaction(pool, (tx) => recordGenerationEvent(
                tx, id, claim.lease_generation, { stage, kind: "failed", failureCode: error.code },
              ));
            }
            throw error;
          }
          if (stage === "register_version" && await registeredAttempt(pool, id)) return decision;
          const recorded = await withTransaction(pool, (tx) => recordGenerationEvent(
            tx, id, claim.lease_generation, decision && typeof decision === "object"
              ? { stage, kind: "repairing", failureCode: "invalid_artifact" }
              : { stage, kind: "completed" },
          ));
          if (!recorded) throw new Error("Generation lease expired.");
          return decision;
        });
        const config = {
          configurable: { thread_id: attemptId },
          signal: AbortSignal.any([controller.signal, deadline, job.signal]),
          durability: "sync" as const,
        };
        const state = await graph.getState(config);
        const completed = state.createdAt && !state.next.length;
        const { rows: [review] } = await pool.query("select decision from input_reviews where attempt_id = $1", [attemptId]);
        const resume = state.next.includes("await_review") && review?.decision && review.decision !== "needs_review"
          ? new Command<unknown, Record<string, never>, never>({ resume: review.decision }) : null;
        const value = completed ? state.values : await graph.invoke(
          state.createdAt ? resume : { attemptId }, config,
        );
        controller.signal.throwIfAborted();
        if (value.decision === "needs_review") {
          if (!await pauseGeneration(pool, claim)) throw new Error("Generation lease expired.");
          return;
        }
        const rejected = value.decision !== "allowed";
        if (!rejected && await registeredAttempt(pool, attemptId)) return;
        if (!rejected && options.requireVersion) throw new Error("Generation version was not registered.");
        if (!await finishGeneration(pool, claim, rejected ? "failed" : "succeeded", rejected ? "content_rejected" : undefined)) {
          throw new Error("Generation lease expired.");
        }
      } catch (error) {
        const failure = error instanceof Error && error.cause instanceof GenerationFailure ? error.cause : error;
        const terminal = failure instanceof GenerationFailure ? failure.code :
          deadline.aborted ? "quota_exceeded" :
          job.retryCount >= job.retryLimit ? "temporarily_unavailable" : undefined;
        if (terminal && await finishGeneration(pool, claim, "failed", terminal)) return;
        await pool.query("update generation_attempts set lease_expires_at = now() where id = $1 and lease_generation = $2 and lease_expires_at > now()", [
          claim.id, claim.lease_generation,
        ]);
        throw new Error("Generation execution interrupted.");
      } finally {
        clearInterval(heartbeat);
      }
    } finally {
      connection.off("error", lostConnection);
      let discard = false;
      try {
        if (locked) await connection.query(`select pg_advisory_unlock(${lock})`, [attemptId]);
      } catch {
        discard = true;
      } finally {
        connection.release(discard);
      }
    }
  });
}

async function registeredAttempt(pool: Pool, attemptId: string) {
  const result = await pool.query(`
    select 1 from game_versions v join generation_attempts a on a.id = v.attempt_id
    where a.id = $1 and a.status = 'succeeded'
  `, [attemptId]);
  return Boolean(result.rowCount);
}
