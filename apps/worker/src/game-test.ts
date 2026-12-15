import { createHash } from "node:crypto";
import type OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import type { Pool } from "pg";
import { z } from "zod";
import { readApprovedImages } from "./game-images.js";
import { GenerationFailure } from "./generation-failure.js";
import { generatedGame } from "./game-generation.js";
import { gamePlan } from "./game-planning.js";
import type { WorkflowStage } from "./generation-workflow.js";
import { readStageResult, saveStageResult } from "./stage-results.js";
import type { ObjectStore } from "./version-artifacts.js";
import { customScreenshotKey } from "./custom-game-test.js";
import { frozenGameplay } from "./frozen-gameplay.js";

const failure = z.enum([
  "ended_at_start", "score_target_unreachable", "won_before_target", "game_mode_mismatch", "browser_test_failed",
  "platform_not_reachable",
]);
const result = z.discriminatedUnion("passed", [
  z.object({ passed: z.literal(true), reason: z.null(), screenshotSha256: z.string().regex(/^[a-f0-9]{64}$/).optional() }),
  z.object({ passed: z.literal(false), reason: failure }),
]);
const repairs = {
  layout: "Separate the spawn, hazards and objectives, and keep a clear path.",
  scoring: "Preserve the exact score target and make separate, reachable one-point items.",
  game_mode: "Keep the planned game mode and its win condition.",
} as const;
const diagnosis = z.object({ fix: z.enum(["layout", "scoring", "game_mode"]) });

export function gameTestStage(pool: Pool, store: ObjectStore, client: OpenAI | undefined, checkerUrl: string) {
  return createGameTest(pool, async (attemptId, revision, signal) => {
    const game = await readStageResult(pool, attemptId, "generate_game", generatedGame, revision);
    const specification = await readStageResult(pool, attemptId, "plan_game", gamePlan);
    if (!game || !specification) throw new Error("Game test input unavailable.");
    const approved = await readApprovedImages(pool, store, attemptId, revision);
    const assets = approved.map(({ id, bytes }) => ({ id, png: Buffer.from(bytes).toString("base64") }));
    const timeout = AbortSignal.timeout(25_000);
    const response = await fetch(checkerUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rules: game.rules, plan: specification.plan, assets }),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!response.ok) throw new Error("Game check service unavailable.");
    const body: unknown = await response.json();
    const verified = result.parse(body);
    if (!verified.passed || !frozenGameplay.getStore()) return verified;
    const { screenshot } = z.object({ screenshot: z.string().max(4_000_000) }).parse(body);
    const bytes = Buffer.from(screenshot, "base64");
    if (!bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) throw new Error("Preset verification screenshot invalid.");
    const screenshotSha256 = createHash("sha256").update(bytes).digest("hex");
    await store.putIfAbsent(customScreenshotKey(attemptId, screenshotSha256), bytes, "image/png");
    return { ...verified, screenshotSha256 };
  }, client ? async (reason, signal) => {
    const response = await client.responses.parse({
      model: process.env.OPENAI_TEXT_MODEL || "gpt-4.1-mini",
      instructions: "Select a regression repair category for the deterministic 2D game browser test failure. Recommend scoring for premature wins, game_mode for a mode mismatch, and layout for spawn or reachability failures.",
      input: reason,
      store: false,
      tools: [],
      text: { format: zodTextFormat(diagnosis, "repair_category") },
    }, { signal });
    return response.output_parsed?.fix;
  } : undefined);
}

export function createGameTest(
  pool: Pool,
  check: (attemptId: string, revision: number, signal?: AbortSignal) => Promise<z.infer<typeof result>>,
  diagnose?: (reason: z.infer<typeof failure>, signal?: AbortSignal) => Promise<keyof typeof repairs | undefined>,
): WorkflowStage {
  const savedTest = z.object({ result, feedback: z.string().optional() });
  return async (stage, attemptId, signal, leaseGeneration, context) => {
    if (stage !== "test_game") return;
    const revision = context?.revision ?? 0;
    let saved = await readStageResult(pool, attemptId, stage, savedTest, revision);
    if (!saved) {
      const verified = await check(attemptId, revision, signal);
      let feedback: string | undefined;
      if (!verified.passed && revision < 2) {
        const proposed = await diagnose?.(verified.reason, signal);
        const fallback = verified.reason === "won_before_target" ? "scoring" :
          verified.reason === "game_mode_mismatch" ? "game_mode" : "layout";
        feedback = repairs[proposed ?? fallback];
      }
      saved = { result: verified, feedback };
      await saveStageResult(pool, attemptId, leaseGeneration, stage, saved, revision);
    }
    if (!saved.result.passed) {
      if (revision >= 2 || !saved.feedback) throw new GenerationFailure("invalid_artifact");
      return { feedback: saved.feedback };
    }
  };
}
