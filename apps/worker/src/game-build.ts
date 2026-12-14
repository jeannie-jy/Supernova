import { packGame } from "@supernova/game-runtime/pack";
import type { Pool } from "pg";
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
