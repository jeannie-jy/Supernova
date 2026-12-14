import { createHash } from "node:crypto";
import type OpenAI from "openai";
import type { Pool } from "pg";
import { z } from "zod";
import { GenerationFailure } from "./generation-failure.js";
import { generatedGame } from "./game-generation.js";
import type { WorkflowStage } from "./generation-workflow.js";
import { moderateInput, type InputModerator } from "./input-review.js";
import { readStageResult, saveStageResult } from "./stage-results.js";
import type { ObjectStore } from "./version-artifacts.js";

export const approvedImages = z.object({
  images: z.array(z.object({
    id: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
    digest: z.string().regex(/^[a-f0-9]{64}$/),
    key: z.string().regex(/^private\/generated-images\/[a-f0-9-]+\/[a-f0-9]{64}\.png$/),
  })).max(3),
});

type Request = z.infer<typeof generatedGame>["images"][number];
type Generate = (request: Request, signal?: AbortSignal) => Promise<Uint8Array>;
const pngSignature = Buffer.from("89504e470d0a1a0a", "hex");
const hash = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");

export function createGameImages(pool: Pool, store: ObjectStore, generate: Generate, moderate: InputModerator): WorkflowStage {
  return async (stage, attemptId, signal, leaseGeneration, context) => {
    if (stage !== "generate_images") return;
    const revision = context?.revision ?? 0;
    if (await readStageResult(pool, attemptId, stage, approvedImages, revision)) return;
    const game = await readStageResult(pool, attemptId, "generate_game", generatedGame, revision);
    if (!game) throw new GenerationFailure("invalid_game_rules");
    const images = [];
    for (const request of game.images) {
      signal?.throwIfAborted();
      const key = `private/generated-images/${attemptId}/${hash(JSON.stringify(request))}.png`;
      let bytes = await store.read(key);
      if (!bytes) {
        const generated = Buffer.from(await generate(request, signal));
        if (generated.length > 8 * 1024 * 1024 || !generated.subarray(0, 8).equals(pngSignature)) {
          throw new GenerationFailure("invalid_generated_image");
        }
        const decision = await moderate([{
          type: "image_url", image_url: { url: "data:image/png;base64," + generated.toString("base64") },
        }], signal);
        if (decision !== "allowed") throw new GenerationFailure("image_review_failed");
        signal?.throwIfAborted();
        await store.putIfAbsent(key, generated, "image/png");
        bytes = await store.read(key);
        if (!bytes) throw new Error("Approved image unavailable after upload.");
      }
      images.push({ id: request.id, key, digest: hash(bytes) });
    }
    await saveStageResult(pool, attemptId, leaseGeneration, stage, { images }, revision);
  };
}

export function gameImagesStage(
  pool: Pool, client: OpenAI, store: ObjectStore,
  generateImage?: (prompt: string, signal?: AbortSignal) => Promise<Uint8Array>,
  moderate: InputModerator = (input, signal) => moderateInput(client, input, signal),
) {
  return createGameImages(pool, store, async (request, signal) => {
    const prompt = `Create one 2D game ${request.role} image. The following describes the artwork. ${request.description}`;
    if (generateImage) return generateImage(prompt, signal);
    const response = await client.images.generate({
      model: process.env.OPENAI_IMAGE_MODEL || "gpt-image-2.6-flare",
      prompt,
      size: "1024x1024",
      quality: "low",
      output_format: "png",
      n: 1,
    }, { signal });
    const image = response.data?.[0]?.b64_json;
    if (!image) throw new GenerationFailure("invalid_generated_image");
    return Buffer.from(image, "base64");
  }, moderate);
}

export async function readApprovedImages(pool: Pool, store: ObjectStore, attemptId: string, revision = 0) {
  const approved = await readStageResult(pool, attemptId, "generate_images", approvedImages, revision);
  if (!approved) throw new Error("Image review has not completed.");
  return Promise.all(approved.images.map(async ({ id, digest, key }) => {
    const bytes = await store.read(key);
    if (!bytes || hash(bytes) !== digest) throw new Error("Approved image failed integrity verification.");
    return { id, bytes };
  }));
}
