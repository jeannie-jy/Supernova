import { z } from "zod";
import { generationProtocolSchema } from "./generation-input.js";
import { platformPaletteSchema } from "./platform-palette.js";

export { platformPaletteSchema } from "./platform-palette.js";

const assetId = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const position = z.strictObject({ x: z.number().nonnegative(), y: z.number().nonnegative() });
const dimensions = {
  width: z.number().positive().max(8_192),
  height: z.number().positive().max(8_192),
};

function artifactPath(directory: "bundle" | "assets") {
  return z.string().max(512).refine((value) => {
    const [prefix, ...segments] = value.split("/");
    return prefix === directory && segments.length > 0 &&
      segments.every((segment) => /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(segment));
  }, `Expected a relative path within ${directory}/.`);
}

const asset = z.strictObject({
  id: assetId,
  path: artifactPath("assets"),
  mediaType: z.enum(["image/png", "image/jpeg", "image/webp", "audio/ogg", "audio/mpeg"]),
  bytes: z.int().positive(),
  sha256: digest,
  required: z.boolean(),
});

export const manifestSchema = z.strictObject({
  schemaVersion: generationProtocolSchema,
  gameId: assetId,
  versionId: assetId,
  runtime: z.strictObject({ id: z.literal("phaser"), protocolVersion: generationProtocolSchema }),
  entry: z.strictObject({
    path: artifactPath("bundle").refine((value) => /\.m?js$/.test(value)),
    mediaType: z.literal("text/javascript"),
    bytes: z.int().positive(),
    sha256: digest,
  }),
  assets: z.array(asset).max(100),
}).superRefine(({ assets, schemaVersion, runtime }, context) => {
  if (schemaVersion !== runtime.protocolVersion) {
    context.addIssue({ code: "custom", path: ["runtime", "protocolVersion"], message: "Manifest and runtime versions must match." });
  }
  for (const field of ["id", "path"] as const) {
    const seen = new Set<string>();
    assets.forEach((item, index) => {
      if (seen.has(item[field])) {
        context.addIssue({ code: "custom", path: ["assets", index, field], message: "Duplicate asset." });
      }
      seen.add(item[field]);
    });
  }
});

const sprite = position.extend({ assetId: assetId.optional() });
const rectangle = position.extend(dimensions);
const base = {
  schemaVersion: z.literal(1),
  world: z.strictObject(dimensions),
  player: sprite.extend({ speed: z.number().positive().max(2_000) }),
  backgroundAssetId: assetId.optional(),
};

export const gameRulesSchema = z.discriminatedUnion("mode", [
  z.strictObject({
    ...base,
    mode: z.literal("top-down"),
    collectibles: z.array(sprite.extend({ points: z.int().positive() })).max(100),
    hazards: z.array(sprite).max(100),
    win: z.discriminatedUnion("type", [
      z.strictObject({ type: z.literal("score"), target: z.int().positive() }),
      z.strictObject({ type: z.literal("survive"), seconds: z.number().positive().max(180) }),
    ]),
    timeLimitSeconds: z.number().positive().max(180).optional(),
  }),
  z.strictObject({
    ...base,
    mode: z.literal("platformer"),
    gravity: z.number().positive().max(4_000),
    jumpSpeed: z.number().positive().max(2_000),
    ground: rectangle,
    platforms: z.array(rectangle).max(100),
    fallBelow: z.number().positive().max(16_384),
    goal: rectangle.extend({ assetId: assetId.optional() }),
    guardian: position.extend({ health: z.int().min(1).max(10) }).optional(),
    pixelPalette: platformPaletteSchema.optional(),
  }),
]);

export const gameArtifactContractSchema = z.strictObject({
  manifest: manifestSchema,
  rules: gameRulesSchema,
}).superRefine(({ manifest, rules }, context) => {
  if (manifest.runtime.protocolVersion !== 1) {
    context.addIssue({ code: "custom", path: ["manifest", "runtime"], message: "Preset rules require protocol v1." });
  }
  const images = new Set(
    manifest.assets.filter((item) => item.required && item.mediaType.startsWith("image/"))
      .map((item) => item.id),
  );

  function check(id: string | undefined, path: (string | number)[]) {
    if (id && !images.has(id)) {
      context.addIssue({ code: "custom", path: ["rules", ...path], message: "Referenced image is missing." });
    }
  }

  check(rules.backgroundAssetId, ["backgroundAssetId"]);
  check(rules.player.assetId, ["player", "assetId"]);
  if (rules.mode === "platformer") {
    check(rules.goal.assetId, ["goal", "assetId"]);
  } else {
    rules.collectibles.forEach((item, index) => check(item.assetId, ["collectibles", index, "assetId"]));
    rules.hazards.forEach((item, index) => check(item.assetId, ["hazards", index, "assetId"]));
  }
});

export type GameManifest = z.infer<typeof manifestSchema>;
export type GameRules = z.infer<typeof gameRulesSchema>;
