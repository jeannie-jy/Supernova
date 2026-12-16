import { z } from "zod";
import { platformPaletteSchema } from "./platform-palette.js";

const description = z.string().trim().min(1).max(1_000);
const ruleId = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);
const positiveInteger = z.int().positive().max(1_000_000);
const mediaKind = z.enum(["document", "image", "video"]);
const sources = z.array(z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("idea"), detail: description }),
  z.strictObject({ kind: mediaKind, attachmentId: z.uuid(), detail: description }),
])).min(1).max(8);

const mechanic = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("horizontal-movement") }),
  z.strictObject({ kind: z.literal("four-way-movement") }),
  z.strictObject({ kind: z.literal("gravity-jump"), gaps: positiveInteger.nullable() }),
  z.strictObject({ kind: z.literal("scrolling-camera") }),
  z.strictObject({ kind: z.literal("guardian-core"), health: positiveInteger }),
  z.strictObject({ kind: z.literal("fixed-collectibles"), pointsEach: positiveInteger, count: positiveInteger.nullable() }),
  z.strictObject({ kind: z.literal("static-hazards") }),
  z.strictObject({
    kind: z.literal("grid-step"), intervalMs: positiveInteger,
    board: z.strictObject({
      columns: z.int().min(4).max(64), rows: z.int().min(4).max(64),
      head: z.tuple([positiveInteger, positiveInteger]),
      firstFruit: z.tuple([positiveInteger, positiveInteger]),
    }).optional(),
  }),
  z.strictObject({ kind: z.literal("body-growth"), initialCells: positiveInteger, cellsPerFruit: positiveInteger }),
  z.strictObject({ kind: z.literal("fruit-respawn"), activeFruit: positiveInteger, location: z.enum(["empty-cell", "fixed"]) }),
  z.strictObject({ kind: z.literal("custom"), name: description }),
]);

const win = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("reach-goal") }),
  z.strictObject({ kind: z.literal("score"), target: positiveInteger }),
  z.strictObject({ kind: z.literal("survive"), seconds: positiveInteger }),
  z.strictObject({ kind: z.literal("custom"), condition: description }),
]);

const loss = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.enum(["fall", "hazard", "wall-collision", "self-collision"]) }),
  z.strictObject({ kind: z.literal("time-limit"), seconds: positiveInteger }),
  z.strictObject({ kind: z.literal("custom"), condition: description }),
]);

const control = z.strictObject({
  action: z.enum(["left", "right", "up", "down", "jump", "attack", "start", "pause", "restart", "custom"]),
  input: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9-]{0,63}$/),
  description,
});
const acceptance = z.strictObject({ setup: description, action: description, expected: description });

export const gameplaySpecSchema = z.strictObject({
  version: z.literal(1),
  title: z.string().trim().min(1).max(80),
  premise: description,
  format: z.enum(["single-player-2d", "other"]),
  initialState: description,
  controls: z.array(control).min(1).max(16),
  rules: z.array(z.strictObject({
    id: ruleId,
    mechanic,
    transition: z.strictObject({ from: description, trigger: description, to: description }),
    sources,
    acceptance,
  })).min(1).max(24),
  ending: z.strictObject({
    id: ruleId,
    mode: z.enum(["finite", "endless"]),
    win: win.nullable(),
    losses: z.array(loss).min(1).max(6),
    restart: description,
    sources,
    acceptance,
  }),
  materials: z.array(z.strictObject({ purpose: description, sources })).max(12),
  preferences: z.strictObject({ palette: platformPaletteSchema.nullable(), visualNotes: z.string().max(1_000) }),
  questions: z.array(z.strictObject({
    text: description,
    sources,
    options: z.array(z.string().trim().min(1).max(120)).min(2).max(4).optional(),
  })).max(8),
}).superRefine((spec, context) => {
  if ((spec.ending.mode === "finite") !== (spec.ending.win !== null)) {
    context.addIssue({ code: "custom", path: ["ending", "win"], message: "A finite game has a win condition. An endless game has none." });
  }
  const ids = new Set([spec.ending.id]);
  spec.rules.forEach(({ id }, index) => {
    if (ids.has(id)) context.addIssue({ code: "custom", path: ["rules", index, "id"], message: "Duplicate rule ID." });
    ids.add(id);
  });
});

export type GameplaySpec = z.infer<typeof gameplaySpecSchema>;
export type GameplayAttachment = { id: string; kind: z.infer<typeof mediaKind> };

export function validateGameplaySources(spec: GameplaySpec, attachments: readonly GameplayAttachment[]) {
  const allowed = new Map(attachments.map(({ id, kind }) => [id, kind]));
  for (const item of [...spec.rules, spec.ending, ...spec.materials, ...spec.questions]) {
    for (const source of item.sources) {
      if (source.kind !== "idea" && allowed.get(source.attachmentId) !== source.kind) {
        throw new Error("Gameplay specification references an unavailable source.");
      }
    }
  }
  return spec;
}
