import { createHash } from "node:crypto";
import type { Pool } from "pg";
import { z } from "zod";
import { readCustomSource } from "./custom-game-generation.js";
import type { WorkflowStage } from "./generation-workflow.js";
import { readStageResult, saveStageResult } from "./stage-results.js";
import type { ObjectStore } from "./version-artifacts.js";

const buildResult = z.object({
  sha256: z.string().regex(/^[a-f0-9]{64}$/).nullable(),
  diagnostic: z.enum(["dependencies", "limits", "source"]).nullable(),
});
const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const bundleKey = (attemptId: string, hash: string) => `private/custom-bundle/${attemptId}/${hash}.mjs`;

export function customGameBuildStage(pool: Pool, store: ObjectStore, compilerUrl: string): WorkflowStage {
  return async (stage, attemptId, signal, leaseGeneration, context) => {
    if (stage !== "build_game") return;
    const revision = context?.revision ?? 0;
    if (await readStageResult(pool, attemptId, stage, buildResult, revision)) return;
    const files = await readCustomSource(pool, store, attemptId, revision);
    const timeout = AbortSignal.timeout(18_000);
    const response = await fetch(compilerUrl, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ files }), signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (response.status === 422 || response.status === 413) {
      const { error } = z.object({ error: z.string() }).safeParse(await response.json().catch(() => null)).data ?? {};
      const diagnostic = error?.includes("Unavailable dependency.") ? "dependencies" :
        error?.includes("limit exceeded") || response.status === 413 ? "limits" : "source";
      await saveStageResult(pool, attemptId, leaseGeneration, stage, { sha256: null, diagnostic }, revision);
      return;
    }
    if (!response.ok) throw new Error("Custom game compiler unavailable.");
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (!bytes.length || bytes.length > 4 * 1024 * 1024) throw new Error("Custom game compiler returned an invalid bundle.");
    const sha256 = digest(bytes);
    signal?.throwIfAborted();
    await store.putIfAbsent(bundleKey(attemptId, sha256), bytes, "text/javascript");
    await saveStageResult(pool, attemptId, leaseGeneration, stage, { sha256, diagnostic: null }, revision);
  };
}

export async function readCustomBuild(pool: Pool, store: ObjectStore, attemptId: string, revision: number) {
  const result = await readStageResult(pool, attemptId, "build_game", buildResult, revision);
  if (!result) throw new Error("Custom game build result unavailable.");
  if (!result.sha256) return { diagnostic: result.diagnostic ?? "source" } as const;
  const bytes = await store.read(bundleKey(attemptId, result.sha256));
  if (!bytes || digest(bytes) !== result.sha256) throw new Error("Custom game bundle unavailable.");
  return { bytes, sha256: result.sha256 } as const;
}
