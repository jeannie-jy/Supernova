import { z } from "zod";

const key = z.string().regex(/^(Arrow(Left|Right|Up|Down)|Space|Enter|Escape|Key[A-Z]|Digit[0-9])$/);
const clickTarget = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("button"), name: z.string().trim().min(1).max(80) }),
  z.strictObject({ kind: z.literal("canvas"), x: z.number().gt(0).lt(1), y: z.number().gt(0).lt(1) }),
]);
export const customCheckTime = { stepMs: 60_000, suiteMs: 300_000 } as const;

export const customGameChecks = z.strictObject({
  cases: z.array(z.strictObject({
    ruleId: z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/),
    steps: z.array(z.strictObject({
      action: z.enum(["press", "click", "restart", "observe", "wait"]),
      key: key.nullable(),
      repeats: z.int().min(1).max(8),
      text: z.string().trim().min(1).max(80).nullable(),
      result: z.enum(["won", "lost", "playing"]).nullable(),
      waitMs: z.int().min(1).max(customCheckTime.stepMs).nullable().optional(),
      clickTarget: clickTarget.nullable().optional(),
    })).min(1).max(12),
  })).min(1).max(26),
}).superRefine(({ cases }, context) => {
  for (const [index, item] of cases.entries()) {
    if (!item.steps.some(({ text }) => text)) {
      context.addIssue({ code: "custom", path: ["cases", index, "steps"], message: "Include an exact visible text assertion." });
    }
    item.steps.forEach((step, stepIndex) => {
      const path = ["cases", index, "steps", stepIndex];
      if ((step.action === "press") !== (step.key !== null)) {
        context.addIssue({ code: "custom", path: [...path, "key"], message: "Set key only for press." });
      }
      if (step.action !== "press" && step.repeats !== 1) {
        context.addIssue({ code: "custom", path: [...path, "repeats"], message: "Use repeats=1 for non-press steps." });
      }
      if ((step.action === "wait") !== (step.waitMs != null)) {
        context.addIssue({ code: "custom", path: [...path, "waitMs"], message: "Set waitMs only for wait." });
      }
      if ((step.action === "click") !== (step.clickTarget != null)) {
        context.addIssue({ code: "custom", path: [...path, "clickTarget"], message: "Set clickTarget only for click." });
      }
      if (step.action === "observe" && !step.text && !step.result) {
        context.addIssue({ code: "custom", path, message: "Observe requires a text or result assertion." });
      }
    });
  }
  if (cases.flatMap(({ steps }) => steps).reduce((total, step) => total + (step.waitMs ?? 0), 0) > customCheckTime.suiteMs) {
    context.addIssue({ code: "custom", path: ["cases"], message: "Checks exceed the total virtual time budget." });
  }
});

export function missingGameplayChecks(ruleIds: readonly string[], checks: unknown) {
  const parsed = customGameChecks.safeParse(checks);
  if (!parsed.success) return [...ruleIds];
  const covered = new Set(parsed.data.cases.map(({ ruleId }) => ruleId));
  return ruleIds.filter((id) => !covered.has(id));
}
