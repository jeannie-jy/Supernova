import { z } from "zod";

const identifier = z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/);
const description = z.string().trim().min(1).max(300);

export const customGamePlanSchema = z.strictObject({
  title: z.string().trim().min(1).max(80),
  premise: z.string().trim().min(1).max(800),
  unsupportedReason: description.nullable(),
  controls: z.array(z.strictObject({
    key: z.enum(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space", "Enter", "KeyR", "KeyW", "KeyA", "KeyS", "KeyD"]),
    action: description,
  })).max(11),
  scene: description,
  initialState: description,
  rules: z.array(z.strictObject({ id: identifier, trigger: description, transition: description })).max(10),
  winCondition: description.nullable(),
  loseCondition: description.nullable(),
  restart: description,
  materials: z.array(z.strictObject({ attachmentId: z.uuid(), purpose: description })).max(5),
  acceptance: z.array(z.strictObject({
    ruleId: identifier,
    action: description,
    expected: description,
  })).max(16),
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
