import { z } from "zod";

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

export const generationSnapshotSchema = generationDraftInputSchema.extend({
  protocolVersion: generationProtocolSchema.optional(),
}).transform((input, context) => {
  const protocolVersion = protocolForMode(input.mode);
  if ((input.protocolVersion ?? 1) !== protocolVersion) {
    context.addIssue({ code: "custom", path: ["protocolVersion"], message: "Generation mode and protocol do not match." });
    return z.NEVER;
  }
  return { ...input, protocolVersion };
});
