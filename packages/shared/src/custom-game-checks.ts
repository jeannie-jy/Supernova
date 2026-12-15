import { z } from "zod";

const key = z.string().regex(/^(Arrow(Left|Right|Up|Down)|Space|Enter|Escape|Key[A-Z]|Digit[0-9])$/);

export const customGameChecks = z.strictObject({
  cases: z.array(z.strictObject({
    ruleId: z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/),
    steps: z.array(z.strictObject({
      action: z.enum(["press", "restart", "observe", "wait"]),
      key: key.nullable(),
      repeats: z.int().min(1).max(8),
      text: z.string().trim().min(1).max(80).nullable(),
      result: z.enum(["won", "lost", "playing"]).nullable(),
      waitMs: z.int().min(1).max(2_000).nullable().optional(),
    })).min(1).max(12),
  })).min(1).max(25),
}).superRefine(({ cases }, context) => {
  for (const [index, item] of cases.entries()) {
    if (!item.steps.some(({ text }) => text) || item.steps.some(({ action, key, repeats }) =>
      (action === "press") !== (key !== null) || (action !== "press" && repeats !== 1)) ||
        item.steps.some(({ action, waitMs }) => (action === "wait") !== (waitMs != null))) {
      context.addIssue({ code: "custom", path: ["cases", index], message: "Checks require bounded input and visible observations." });
    }
  }
  if (cases.flatMap(({ steps }) => steps).reduce((total, step) => total + (step.waitMs ?? 0), 0) > 8_000) {
    context.addIssue({ code: "custom", path: ["cases"], message: "Checks exceed the total wait budget." });
  }
});

export function missingGameplayChecks(ruleIds: readonly string[], checks: unknown) {
  const parsed = customGameChecks.safeParse(checks);
  if (!parsed.success) return [...ruleIds];
  const covered = new Set(parsed.data.cases.map(({ ruleId }) => ruleId));
  return ruleIds.filter((id) => !covered.has(id));
}
