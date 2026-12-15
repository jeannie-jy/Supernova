import { packGame } from "@supernova/game-runtime/pack";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { manifestSchema } from "@supernova/shared";
import type { Pool } from "pg";
import { readCustomBuild } from "./custom-game-build.js";
import { savedCustomVerification } from "./custom-game-test.js";
import { generatedGame } from "./game-generation.js";
import { readApprovedImages } from "./game-images.js";
import { readStageResult } from "./stage-results.js";
import type { ObjectStore } from "./version-artifacts.js";

export async function buildGeneratedGame(pool: Pool, store: ObjectStore, attemptId: string, directory: string, revision = 0) {
  const { rows: [task] } = await pool.query<{ game_id: string }>(`
    select t.game_id from generation_attempts a join generation_tasks t on t.id = a.task_id where a.id = $1
  `, [attemptId]);
  const game = await readStageResult(pool, attemptId, "generate_game", generatedGame, revision);
  if (!game || !task) throw new Error("Game rules unavailable.");
  return packGame(directory, {
    gameId: task.game_id,
    versionId: attemptId,
    rules: game.rules,
    images: await readApprovedImages(pool, store, attemptId, revision),
  });
}

export async function packVerifiedCustomGame(pool: Pool, store: ObjectStore, attemptId: string, directory: string, revision: number) {
  const { rows: [task] } = await pool.query<{ game_id: string }>(`
    select t.game_id from generation_attempts a join generation_tasks t on t.id = a.task_id where a.id = $1
  `, [attemptId]);
  const test = await readStageResult(pool, attemptId, "test_game", savedCustomVerification, revision);
  const bundle = await readCustomBuild(pool, store, attemptId, revision);
  if (!task || !test?.result?.passed || !bundle.bytes || test.bundleSha256 !== bundle.sha256) {
    throw new Error("Custom game bundle must match verified output.");
  }
  const images = await readApprovedImages(pool, store, attemptId, revision);
  const manifest = manifestSchema.parse({
    schemaVersion: 2, runtime: { id: "phaser", protocolVersion: 2 },
    gameId: task.game_id, versionId: attemptId,
    entry: { path: "bundle/index.mjs", mediaType: "text/javascript", bytes: bundle.bytes.length, sha256: bundle.sha256 },
    assets: images.map(({ id, bytes }) => ({
      id, path: `assets/${id}.png`, bytes: bytes.length, mediaType: "image/png", required: true,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    })),
  });
  await mkdir(join(directory, "bundle"), { recursive: true });
  await mkdir(join(directory, "assets"), { recursive: true });
  await Promise.all([
    writeFile(join(directory, manifest.entry.path), bundle.bytes),
    ...manifest.assets.map(({ path }, index) => writeFile(join(directory, path), images[index].bytes)),
    writeFile(join(directory, "manifest.json"), JSON.stringify(manifest)),
  ]);
  return manifest;
}
