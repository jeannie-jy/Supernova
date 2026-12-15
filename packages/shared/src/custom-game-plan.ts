import { z } from "zod";
import type { GameplaySpec } from "./gameplay-spec.js";

const identifier = z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/);
const description = z.string().trim().min(1).max(300);
const specDescription = z.string().trim().min(1).max(1_000);

export const customGamePlanSchema = z.strictObject({
  title: z.string().trim().min(1).max(80),
  premise: specDescription,
  unsupportedReason: description.nullable(),
  controls: z.array(z.strictObject({
    key: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9-]{0,63}$/),
    action: specDescription,
  })).max(16),
  scene: specDescription,
  initialState: specDescription,
  rules: z.array(z.strictObject({ id: identifier, trigger: specDescription, transition: specDescription })).max(25),
  winCondition: specDescription.nullable(),
  loseCondition: specDescription.nullable(),
  restart: specDescription,
  materials: z.array(z.strictObject({ attachmentId: z.uuid(), purpose: specDescription })).max(5),
  acceptance: z.array(z.strictObject({
    ruleId: identifier,
    action: specDescription,
    expected: specDescription,
  })).max(25),
});

export type CustomGamePlan = z.infer<typeof customGamePlanSchema>;

export function validateCustomGamePlan(plan: CustomGamePlan, attachmentIds: Iterable<string>) {
  if (plan.unsupportedReason) return true;
  const available = new Set(attachmentIds);
  const rules = new Set(plan.rules.map(({ id }) => id));
  const covered = new Set(plan.acceptance.map(({ ruleId }) => ruleId));
  const keys = new Set(plan.controls.map(({ key }) => key));
  return Boolean(plan.winCondition && plan.loseCondition && keys.size && rules.size) &&
    keys.size === plan.controls.length && rules.size === plan.rules.length &&
    rules.size === covered.size && [...rules].every((id) => covered.has(id)) &&
    plan.materials.every(({ attachmentId }) => available.delete(attachmentId));
}

export function customPlanFromGameplay(spec: GameplaySpec): CustomGamePlan {
  const materials = new Map<string, string>();
  for (const { sources, purpose } of spec.materials) {
    for (const source of sources) {
      if (source.kind !== "idea" && !materials.has(source.attachmentId)) materials.set(source.attachmentId, purpose);
    }
  }
  const { ending } = spec;
  return customGamePlanSchema.parse({
    title: spec.title, premise: spec.premise, unsupportedReason: null,
    controls: spec.controls.map(({ input, description }) => ({
      key: /^[a-z]$/i.test(input) ? "Key" + input.toUpperCase() : input, action: description,
    })),
    scene: spec.preferences.visualNotes.trim() || spec.premise,
    initialState: spec.initialState,
    rules: [
      ...spec.rules.map(({ id, transition }) => ({ id, trigger: transition.trigger, transition: transition.to })),
      { id: ending.id, trigger: ending.acceptance.action, transition: ending.acceptance.expected },
    ],
    winCondition: ending.win ? ending.acceptance.expected : null,
    loseCondition: ending.losses.map((loss) =>
      loss.kind === "custom" ? loss.condition : loss.kind === "time-limit" ? loss.seconds + " seconds" : loss.kind)
      .join(" / ").slice(0, 1_000),
    restart: ending.restart,
    materials: Array.from(materials, ([attachmentId, purpose]) => ({ attachmentId, purpose })),
    acceptance: [...spec.rules, ending].map(({ id, acceptance }) =>
      ({ ruleId: id, action: acceptance.action, expected: acceptance.expected })),
  });
}
