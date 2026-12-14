import { S3Client } from "@aws-sdk/client-s3";
import OpenAI from "openai";
import type { Pool } from "pg";
import { PgBoss } from "pg-boss";
import { attachmentLoader, assetUnderstandingStage } from "./asset-understanding.js";
import { finalizeGameStage } from "./finalize-game.js";
import { gameGenerationStage } from "./game-generation.js";
import { gameImagesStage } from "./game-images.js";
import { gamePlanningStage } from "./game-planning.js";
import { gameTestStage } from "./game-test.js";
import { startGenerationConsumer } from "./generation-consumer.js";
import { inputReviewStage, moderateInput } from "./input-review.js";
import { startPublicationConsumer } from "./publication-consumer.js";
import { budgetedModelFetch } from "./model-budget.js";
import { createArtifactStore } from "./version-artifacts.js";

export async function startGenerationPipeline(pool: Pool) {
  const { OPENAI_API_KEY, S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, GAME_CHECK_URL } = process.env;
  if (!OPENAI_API_KEY) return;
  if (!S3_ENDPOINT || !S3_BUCKET || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY || !GAME_CHECK_URL) {
    throw new Error("Generation requires storage and game checker configuration.");
  }
  const openai = new OpenAI({ apiKey: OPENAI_API_KEY, timeout: 45_000, maxRetries: 0, fetch: budgetedModelFetch(pool) });
  const storage = new S3Client({
    endpoint: S3_ENDPOINT,
    region: process.env.S3_REGION ?? "us-east-1",
    forcePathStyle: true,
    credentials: { accessKeyId: S3_ACCESS_KEY_ID, secretAccessKey: S3_SECRET_ACCESS_KEY },
  });
  const store = createArtifactStore(storage, S3_BUCKET);
  const load = attachmentLoader(pool, openai, storage, S3_BUCKET);
  const handlers = {
    review_input: inputReviewStage(pool, openai, load),
    understand_assets: assetUnderstandingStage(pool, openai, load),
    plan_game: gamePlanningStage(pool, openai),
    generate_game: gameGenerationStage(pool, openai),
    generate_images: gameImagesStage(pool, openai, store),
    test_game: gameTestStage(pool, store, openai, GAME_CHECK_URL),
    register_version: finalizeGameStage(pool, store),
  };
  const boss = new PgBoss({
    host: process.env.DATABASE_HOST,
    database: process.env.POSTGRES_DB,
    user: process.env.POSTGRES_USER,
    password: process.env.POSTGRES_PASSWORD,
    migrate: false,
    schedule: false,
  });
  boss.on("error", () => console.error("Generation queue connection error."));
  await startGenerationConsumer(pool, boss, (stage, id, signal, leaseGeneration, context) =>
    stage === "queued" || stage === "build_game" ? Promise.resolve() :
      handlers[stage](stage, id, signal, leaseGeneration, context), { requireVersion: true });
  const publicationReviewer = new OpenAI({ apiKey: OPENAI_API_KEY, timeout: 45_000, maxRetries: 0 });
  await startPublicationConsumer(pool, boss, store, (input, signal) => moderateInput(publicationReviewer, input, signal));
}
