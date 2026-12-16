import { createHash } from "node:crypto";
import type OpenAI from "openai";
import type { Pool } from "pg";
import { z } from "zod";
import { readCustomSource } from "./custom-game-generation.js";
import { readCustomBuild } from "./custom-game-build.js";
import { GenerationFailure } from "./generation-failure.js";
import type { WorkflowStage } from "./generation-workflow.js";
import { readApprovedImages } from "./game-images.js";
import { readStageResult, saveStageResult } from "./stage-results.js";
import type { ObjectStore } from "./version-artifacts.js";
import { frozenGameplay } from "./frozen-gameplay.js";
import { customPlanningResult, customVerificationScope, planCustomChecks } from "./custom-game-check-planning.js";

const verification = z.object({
  passed: z.boolean(),
  reason: z.enum(["ended_at_start", "custom_expectation_failed", "browser_test_failed", "load"]).nullable(),
  ruleId: z.string().max(64).optional(),
  observation: z.object({
    step: z.int().min(1).max(12),
    expected: z.string().max(160),
    actual: z.string().max(160),
  }).optional(),
});
const screenshotDigest = z.string().regex(/^[a-f0-9]{64}$/);
export const customScreenshotKey = (attemptId: string, digest: string) => `private/custom-screenshot/${attemptId}/${digest}.png`;
export const savedCustomVerification = z.object({
  result: verification.optional(),
  feedback: z.string().max(400).optional(),
  casesError: z.string().max(400).optional(),
  bundleSha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  screenshotSha256: screenshotDigest.optional(),
  endingMode: z.enum(["finite", "endless"]).optional(),
  ruleIds: z.array(z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/)).max(25).optional(),
});
const buildFeedback = {
  dependencies: "Use only Phaser or relative imports to the submitted files.",
  limits: "Reduce the number and size of files and keep the game compact.",
  source: "Return valid TypeScript. Use Phaser input and host capabilities, without browser globals.",
};

export function customGameTestStage(pool: Pool, store: ObjectStore, client: OpenAI, checkerUrl: string): WorkflowStage {
  return async (stage, attemptId, signal, leaseGeneration, context) => {
    if (stage !== "test_game") return;
    const revision = context?.revision ?? 0;
    const saved = await readStageResult(pool, attemptId, stage, savedCustomVerification, revision);
    if (saved) {
      if (saved.casesError) throw new GenerationFailure("invalid_test_cases");
      if (saved.feedback && revision < 2) return { feedback: saved.feedback };
      if (!saved.result?.passed) throw new GenerationFailure("invalid_artifact");
      return;
    }
    const complete = async (record: z.infer<typeof savedCustomVerification>) => {
      await saveStageResult(pool, attemptId, leaseGeneration, stage, record, revision);
      if (record.casesError) throw new GenerationFailure("invalid_test_cases");
      if (record.feedback && revision < 2) return { feedback: record.feedback };
      if (!record.result?.passed) throw new GenerationFailure("invalid_artifact");
    };
    const build = await readCustomBuild(pool, store, attemptId, revision);
    if (build.diagnostic) return complete({ feedback: buildFeedback[build.diagnostic] });
    const spec = await readStageResult(pool, attemptId, "plan_game", customPlanningResult);
    if (!spec) throw new GenerationFailure("invalid_custom_plan");
    const gameplay = frozenGameplay.getStore()?.spec;
    const { endingMode, snake, independentlyChecked, ruleIds } = customVerificationScope(spec.plan, gameplay);
    const bundle = Buffer.from(build.bytes).toString("base64");
    // Attempts checkpointed before checks moved into planning still need their original recovery path.
    const planned = spec.checks !== undefined ? { checks: spec.checks } :
      await planCustomChecks(client, spec.plan, gameplay, signal, await readCustomSource(pool, store, attemptId, revision));
    if ("casesError" in planned && planned.casesError) return complete({ casesError: planned.casesError });
    const checks = planned.checks ?? undefined;
    const images = await readApprovedImages(pool, store, attemptId, revision);
    const assets = images.map(({ id, bytes }) => ({ id, mediaType: "image/png", bytes: Buffer.from(bytes).toString("base64") }));
    const tested = await fetch(new URL("/test-custom", checkerUrl), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bundle, checks, assets, endingMode, snake }), signal,
    });
    if (!tested.ok) throw new Error("Custom game test service unavailable.");
    const { screenshot, ...result } = verification.extend({ screenshot: z.string().max(4_000_000).optional() }).parse(await tested.json());
    if (result.reason === "browser_test_failed") throw new Error("Custom browser verification could not complete.");
    let screenshotSha256;
    if (result.passed) {
      if (!screenshot) throw new Error("Custom game verification screenshot unavailable.");
      const bytes = Buffer.from(screenshot, "base64");
      if (bytes.length > 3_000_000 || !bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) {
        throw new Error("Custom game verification screenshot invalid.");
      }
      screenshotSha256 = createHash("sha256").update(bytes).digest("hex");
      await store.putIfAbsent(customScreenshotKey(attemptId, screenshotSha256), bytes, "image/png");
    }
    const failedRule = spec.plan.acceptance.find(({ ruleId }) => ruleId === result.ruleId);
    const observation = result.observation;
    const feedback = observation
      ? `Rule ${result.ruleId}, step ${observation.step}. Expected ${observation.expected}. Observed ${observation.actual}.`
      : failedRule ? `Fix rule ${failedRule.ruleId}: ${failedRule.expected}` :
        "Fix the browser startup and show the initial playable state before reporting a result.";
    return complete({
      result, endingMode, ruleIds: result.passed ? [...ruleIds, ...independentlyChecked] : undefined,
      bundleSha256: build.sha256, screenshotSha256, feedback: result.passed ? undefined : feedback.slice(0, 400) });
  };
}
