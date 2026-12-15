import { z } from "zod";
import { gameplaySpecSchema } from "./gameplay-spec.js";
import { presetCapabilities } from "./preset-capabilities.js";

export const generationModeSchema = z.enum(["preset", "custom"]);
export const generationProtocolSchema = z.union([z.literal(1), z.literal(2)]);
export type GenerationMode = z.infer<typeof generationModeSchema>;

export function protocolForMode(mode: GenerationMode): 1 | 2 {
  return mode === "custom" ? 2 : 1;
}

export const generationDraftInputSchema = z.object({
  mode: generationModeSchema.default("preset"),
  idea: z.string().trim().min(1).max(4000),
  attachments: z.array(z.object({
    id: z.uuid(),
    purpose: z.string().trim().max(250),
  })).max(5).refine((items) => new Set(items.map(({ id }) => id)).size === items.length),
});

export const gameplayInputSchema = generationDraftInputSchema.omit({ mode: true });
export const gameplayAnalysisQueue = "gameplay-analysis";
export const gameplayAnalysisStatus = z.enum(["pending", "needs_review", "rejected", "failed", "ready"]);

export const frozenGameplaySchema = z.strictObject({
  analysisId: z.uuid(),
  capabilityVersion: z.int().positive(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  preset: z.enum(Object.keys(presetCapabilities) as (keyof typeof presetCapabilities)[]).nullable(),
  spec: gameplaySpecSchema,
});

export const generationSnapshotSchema = generationDraftInputSchema.extend({
  protocolVersion: generationProtocolSchema.optional(),
  gameplay: frozenGameplaySchema.optional(),
}).transform((input, context) => {
  const protocolVersion = protocolForMode(input.mode);
  if ((input.protocolVersion ?? 1) !== protocolVersion ||
      (input.gameplay && (input.gameplay.preset === null) !== (input.mode === "custom"))) {
    context.addIssue({ code: "custom", path: ["protocolVersion"], message: "Generation mode and protocol do not match." });
    return z.NEVER;
  }
  return { ...input, protocolVersion };
});
