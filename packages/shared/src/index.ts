import { z } from "zod";

export { attachmentFormat, attachmentFormats } from "./attachments.js";
export {
  generationStages, generationEventLabels, generationErrors, generationStatusLabels,
  type GenerationStage, type GenerationEventKind, type GenerationErrorCode,
} from "./generation-progress.js";

export const serviceIdentitySchema = z.strictObject({
  platform: z.literal("Supernova"),
  service: z.enum(["web", "worker"]),
});

export type ServiceIdentity = z.infer<typeof serviceIdentitySchema>;

export {
  gameArtifactContractSchema,
  gameRulesSchema,
  manifestSchema,
  platformPaletteSchema,
  type GameManifest,
  type GameRules,
} from "./game-contract.js";
export { legacyCoverKey, publicationMetadata, versionScreenshotKey } from "./publication.js";
export { customGamePlanSchema, customPlanFromGameplay, validateCustomGamePlan, type CustomGamePlan } from "./custom-game-plan.js";
export { customCheckTime, customGameChecks, missingGameplayChecks } from "./custom-game-checks.js";
export { gameplaySpecSchema, validateGameplaySources, type GameplaySpec, type GameplayAttachment } from "./gameplay-spec.js";
export { matchGameplayPreset, presetCapabilities, presetCapabilityVersion, type GameplayRoute, type PresetName } from "./preset-capabilities.js";
export { snakeVerification } from "./snake-verification.js";
export { positiveLimit } from "./positive-limit.js";
export { draftReviewEvidence } from "./draft-review.js";
export {
  generationDraftInputSchema, generationModeSchema, generationProtocolSchema, generationSnapshotSchema,
  frozenGameplaySchema, gameplayInputSchema, gameplayAnalysisQueue, gameplayAnalysisStatus,
  protocolForMode, type GenerationMode,
} from "./generation-input.js";
