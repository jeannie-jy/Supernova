import { mkdtemp, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { legacyCoverKey, versionScreenshotKey } from "@supernova/shared";
import type { Pool } from "pg";
import { z } from "zod";
import { buildGeneratedGame, packVerifiedCustomGame } from "./game-build.js";
import { savedCustomVerification } from "./custom-game-test.js";
import { recordGenerationEvent } from "./generation-events.js";
import { withTransaction } from "./generation-lease.js";
import type { WorkflowStage } from "./generation-workflow.js";
import { readStageResult } from "./stage-results.js";
import { uploadVersion, type ObjectStore } from "./version-artifacts.js";
import { frozenGameplay } from "./frozen-gameplay.js";

const approved = z.object({
  result: z.object({ passed: z.boolean(), screenshotSha256: z.string().regex(/^[a-f0-9]{64}$/).optional() }),
});

export function finalizeGameStage(pool: Pool, store: ObjectStore): WorkflowStage {
  return async (stage, attemptId, signal, leaseGeneration, context) => {
    if (stage !== "register_version") return;
    const revision = context?.revision ?? 0;
    const custom = context?.protocolVersion === 2;
    const gameplay = frozenGameplay.getStore();
    let screenshotSha256: string | undefined;
    if (!custom) {
      const test = await readStageResult(pool, attemptId, "test_game", approved, revision);
      if (!test?.result.passed) throw new Error("Game verification is required.");
      screenshotSha256 = test.result.screenshotSha256;
    }
    const { rows: [existing] } = await pool.query("select id from game_versions where attempt_id = $1", [attemptId]);
    if (existing) return;

    const directory = await mkdtemp(join(tmpdir(), "supernova-version-"));
    try {
      const pack = custom ? packVerifiedCustomGame : buildGeneratedGame;
      const candidate = await pack(pool, store, attemptId, directory, revision);
      const evidence = custom ? await readStageResult(pool, attemptId, "test_game", savedCustomVerification, revision) : undefined;
      screenshotSha256 ??= evidence?.screenshotSha256;
      if ((custom || gameplay) && !screenshotSha256) throw new Error("Game verification screenshot is required.");
      const { manifest, manifestHash, manifestObjectKey } = await uploadVersion(directory, store, candidate.gameId);
      if (screenshotSha256) {
        const bytes = await store.read(versionScreenshotKey(attemptId, screenshotSha256));
        if (!bytes || createHash("sha256").update(bytes).digest("hex") !== screenshotSha256) {
          throw new Error("Game verification screenshot digest does not match.");
        }
        if (!custom && !gameplay) {
          await store.putIfAbsent(legacyCoverKey(manifest.gameId, manifest.versionId), bytes, "image/png");
        }
      }
      signal?.throwIfAborted();
      await withTransaction(pool, async (tx) => {
        const { rows: [attempt] } = await tx.query<{ task_id: string; game_id: string }>(`
          select a.task_id, t.game_id from generation_attempts a
          join generation_tasks t on t.id = a.task_id
          where a.id = $1 and a.lease_generation = $2 and a.status = 'running'
            and a.lease_expires_at > now() for update of a
        `, [attemptId, leaseGeneration]);
        if (!attempt || attempt.game_id !== manifest.gameId) throw new Error("Generation lease expired.");
        await tx.query("select id from games where id = $1 for update", [manifest.gameId]);
        await tx.query(`
          insert into game_versions (
            id, game_id, attempt_id, version_no, manifest_object_key, manifest_sha256,
            resource_index, runtime_protocol_version, generation_mode, verification
          )
          select $1, $2, $1, coalesce(max(version_no), 0) + 1, $3, $4, $5, $6, $7, $8
          from game_versions where game_id = $2
        `, [
          attemptId, manifest.gameId, manifestObjectKey, manifestHash,
          JSON.stringify([manifest.entry, ...manifest.assets]), manifest.runtime.protocolVersion,
          custom ? "custom" : "preset",
          custom || gameplay ? JSON.stringify({
            revision, manifestSha256: manifestHash, bundleSha256: manifest.entry.sha256,
            screenshotSha256,
            endingMode: gameplay?.spec.ending.mode,
            gameplaySha256: gameplay?.sha256,
            ruleIds: gameplay && (evidence?.ruleIds ?? [...gameplay.spec.rules.map(({ id }) => id), gameplay.spec.ending.id]),
          }) : null,
        ]);
        const recorded = await recordGenerationEvent(tx, attemptId, leaseGeneration, { stage, kind: "completed" });
        if (!recorded) throw new Error("Generation lease expired.");
        await tx.query(`
          update generation_attempts set status = 'succeeded', finished_at = now(), lease_expires_at = null
          where id = $1
        `, [attemptId]);
        await tx.query("update generation_tasks set status = 'succeeded' where id = $1", [attempt.task_id]);
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  };
}
