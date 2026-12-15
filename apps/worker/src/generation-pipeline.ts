import { S3Client } from "@aws-sdk/client-s3";
import OpenAI from "openai";
import type { Pool } from "pg";
import { PgBoss } from "pg-boss";
import { attachmentLoader, assetUnderstandingStage } from "./asset-understanding.js";
import { dashscopeMedia } from "./dashscope-media.js";
import { customGamePlanningStage } from "./custom-game-planning.js";
import { customGameGenerationStage, customGameMaterials } from "./custom-game-generation.js";
import { customGameTestStage } from "./custom-game-test.js";
import { customGameBuildStage } from "./custom-game-build.js";
import { finalizeGameStage } from "./finalize-game.js";
import { gameGenerationStage, generatedGame } from "./game-generation.js";
import { gameImagesStage } from "./game-images.js";
import { gamePlanningStage } from "./game-planning.js";
import { gameTestStage } from "./game-test.js";
import { GenerationFailure } from "./generation-failure.js";
import { greenModerator } from "./green-moderation.js";
import { startGenerationConsumer } from "./generation-consumer.js";
import { createInputReview, moderateInput, type InputModerator } from "./input-review.js";
import { startPublicationConsumer } from "./publication-consumer.js";
import { budgetedModelFetch } from "./model-budget.js";
import { readStageResult } from "./stage-results.js";
import { createArtifactStore } from "./version-artifacts.js";
import { startGameplayAnalysisConsumer } from "./gameplay-analysis.js";

export async function startGenerationPipeline(pool: Pool) {
  const { OPENAI_API_KEY, S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, GAME_CHECK_URL } = process.env;
  const responsesBaseURL = process.env.OPENAI_RESPONSES_BASE_URL;
  const responsesApiKey = process.env.OPENAI_RESPONSES_API_KEY;
  if (Boolean(responsesBaseURL) !== Boolean(responsesApiKey)) {
    throw new Error("The Responses provider requires both a base URL and an API key.");
  }
  const dashscopeKey = process.env.DASHSCOPE_API_KEY;
  const greenId = process.env.ALIBABA_CLOUD_ACCESS_KEY_ID;
  const greenSecret = process.env.ALIBABA_CLOUD_ACCESS_KEY_SECRET;
  if (Boolean(greenId) !== Boolean(greenSecret)) {
    throw new Error("Alibaba Cloud moderation requires both parts of the RAM AccessKey.");
  }
  if (!OPENAI_API_KEY && !responsesApiKey && !dashscopeKey && !greenId) return;
  if (!OPENAI_API_KEY && !(responsesApiKey && dashscopeKey && greenId && greenSecret)) {
    throw new Error("Generation requires credentials for Responses, media and moderation.");
  }
  if (!S3_ENDPOINT || !S3_BUCKET || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY || !GAME_CHECK_URL) {
    throw new Error("Generation requires storage and game checker configuration.");
  }
  const openai = new OpenAI({
    apiKey: OPENAI_API_KEY || responsesApiKey,
    baseURL: OPENAI_API_KEY ? undefined : responsesBaseURL,
    timeout: 45_000, maxRetries: 0, fetch: budgetedModelFetch(pool),
  });
  const responses = responsesBaseURL && responsesApiKey
    ? openai.withOptions({ baseURL: responsesBaseURL, apiKey: responsesApiKey })
    : openai;
  const storage = new S3Client({
    endpoint: S3_ENDPOINT,
    region: process.env.S3_REGION ?? "us-east-1",
    forcePathStyle: true,
    credentials: { accessKeyId: S3_ACCESS_KEY_ID, secretAccessKey: S3_SECRET_ACCESS_KEY },
  });
  const store = createArtifactStore(storage, S3_BUCKET);
  const media = dashscopeKey ? dashscopeMedia(pool, dashscopeKey, process.env.DASHSCOPE_WORKSPACE_ID) : undefined;
  const green = greenId && greenSecret ? greenModerator(pool, greenId, greenSecret) : undefined;
  const moderate: InputModerator = green ?? ((input, signal) => moderateInput(openai, input, signal));
  const load = attachmentLoader(pool, openai, storage, S3_BUCKET, media?.transcribe);
  const handlers = {
    review_input: createInputReview(pool, moderate, load),
    understand_assets: assetUnderstandingStage(pool, responses, load),
    plan_game: gamePlanningStage(pool, responses),
    generate_game: gameGenerationStage(pool, responses),
    generate_images: gameImagesStage(pool, openai, store, media?.image, moderate, async (attemptId, revision, protocol) => {
      if (protocol === 2) return customGameMaterials(pool, load, attemptId, revision);
      const game = await readStageResult(pool, attemptId, "generate_game", generatedGame, revision);
      if (!game) throw new GenerationFailure("invalid_game_rules");
      return game;
    }),
    test_game: gameTestStage(pool, store, responses, GAME_CHECK_URL),
    register_version: finalizeGameStage(pool, store),
  };
  const customPlan = customGamePlanningStage(pool, responses);
  const customGenerate = customGameGenerationStage(pool, responses, store);
  const customBuild = customGameBuildStage(pool, store,
    process.env.CUSTOM_BUILD_URL ?? "http://custom-build:3004/compile");
  const customTest = customGameTestStage(pool, store, responses, GAME_CHECK_URL);
  const boss = new PgBoss({
    host: process.env.DATABASE_HOST,
    database: process.env.POSTGRES_DB,
    user: process.env.POSTGRES_USER,
    password: process.env.POSTGRES_PASSWORD,
    migrate: false,
    schedule: false,
  });
  boss.on("error", () => console.error("Generation queue connection error."));
  await startGenerationConsumer(pool, boss, async (stage, id, signal, leaseGeneration, context) => {
    if (context?.protocolVersion === 2) {
      if (stage === "plan_game") return customPlan(stage, id, signal, leaseGeneration, context);
      if (stage === "generate_game") return customGenerate(stage, id, signal, leaseGeneration, context);
      if (stage === "build_game") return customBuild(stage, id, signal, leaseGeneration, context);
      if (stage === "test_game") return customTest(stage, id, signal, leaseGeneration, context);
    }
    if (stage !== "queued" && stage !== "build_game") {
      return handlers[stage](stage, id, signal, leaseGeneration, context);
    }
  }, { requireVersion: true });
  await startGameplayAnalysisConsumer(pool, boss, responses, moderate, load);
  const publicationReviewer = openai.withOptions({ fetch: globalThis.fetch });
  await startPublicationConsumer(pool, boss, store, green ?? ((input, signal) => moderateInput(publicationReviewer, input, signal)));
}
