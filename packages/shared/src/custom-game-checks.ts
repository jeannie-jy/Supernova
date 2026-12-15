import { z } from "zod";

const key = z.enum(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space", "Enter", "KeyR", "KeyW", "KeyA", "KeyS", "KeyD"]);

export const customGameChecks = z.strictObject({
  cases: z.array(z.strictObject({
    ruleId: z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/),
    steps: z.array(z.strictObject({
      action: z.enum(["press", "restart", "observe"]),
      key: key.nullable(),
      repeats: z.int().min(1).max(8),
      text: z.string().trim().min(1).max(80).nullable(),
      result: z.enum(["won", "lost", "playing"]).nullable(),
    })).min(1).max(12),
  })).min(1).max(12),
}).superRefine(({ cases }, context) => {
  for (const [index, item] of cases.entries()) {
    if (!item.steps.some(({ text }) => text) || item.steps.some(({ action, key, repeats }) =>
      (action === "press") !== (key !== null) || (action !== "press" && repeats !== 1))) {
      context.addIssue({ code: "custom", path: ["cases", index], message: "Checks require bounded input and visible observations." });
    }
  }
});

export function missingGameplayChecks(ruleIds: readonly string[], checks: unknown) {
  const parsed = customGameChecks.safeParse(checks);
  if (!parsed.success) return [...ruleIds];
  const covered = new Set(parsed.data.cases.map(({ ruleId }) => ruleId));
  return ruleIds.filter((id) => !covered.has(id));
}
