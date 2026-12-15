import { describe, expect, it } from "vitest";
import { gameplaySpecSchema, validateGameplaySources, type GameplaySpec } from "../src/gameplay-spec.js";
import { matchGameplayPreset } from "../src/preset-capabilities.js";
import { customPlanFromGameplay } from "../src/custom-game-plan.js";
import { missingGameplayChecks } from "../src/custom-game-checks.js";

const documentId = "04544344-4ad8-45e2-9dd4-3315e6708281";
const imageId = "c092ee89-22da-48fa-83a9-1de92e2455db";
const videoId = "db526c0f-c761-441f-9726-f34501318b30";
const idea = { kind: "idea", detail: "Creator's gameplay description" } as const;
type Rule = GameplaySpec["rules"][number];

function rule(mechanic: Rule["mechanic"], sources: Rule["sources"] = [idea]): Rule {
  return {
    id: mechanic.kind, mechanic, sources,
    transition: { from: "Playing", trigger: "Player moves", to: "Board updates" },
    acceptance: { setup: "Start a run", action: "Move the player", expected: "Observe the change" },
  };
}

const platformer: GameplaySpec = {
  version: 1, title: "霜松冰窟", premise: "Cross the caves and reach the exit.", format: "single-player-2d",
  initialState: "Start at the left before two gaps.",
  controls: [
    { action: "right", input: "ArrowRight", description: "Move right" },
    { action: "jump", input: "Space", description: "Jump" },
    { action: "attack", input: "KeyJ", description: "Attack the guardian" },
  ],
  rules: [
    rule({ kind: "horizontal-movement" }),
    rule({ kind: "gravity-jump", gaps: 2 }, [{ kind: "document", attachmentId: documentId, detail: "Two gaps" }]),
    rule({ kind: "scrolling-camera" }, [{ kind: "video", attachmentId: videoId, detail: "Camera follows the player" }]),
    rule({ kind: "guardian-core", health: 3 }),
  ],
  ending: {
    id: "ending", mode: "finite", win: { kind: "reach-goal" }, losses: [{ kind: "fall" }],
    restart: "Return to cave entrance", sources: [idea],
    acceptance: { setup: "Start a run", action: "Cross the cave to the exit", expected: "The game ends with a win" },
  },
  materials: [{ purpose: "Cave palette", sources: [{ kind: "image", attachmentId: imageId, detail: "Ice cave background" }] }],
  preferences: { palette: "ice", visualNotes: "Pixel art" },
  questions: [],
};

const collect: GameplaySpec = {
  ...platformer, title: "Collect stars",
  controls: [{ action: "right", input: "ArrowRight", description: "Move right" }],
  rules: [
    rule({ kind: "four-way-movement" }),
    rule({ kind: "fixed-collectibles", pointsEach: 1, count: 8 }),
    rule({ kind: "static-hazards" }),
  ],
  ending: { ...platformer.ending, win: { kind: "score", target: 8 }, losses: [{ kind: "hazard" }] },
};

const snake: GameplaySpec = {
  ...collect, title: "荧光温室", initialState: "The snake starts with three cells and one fixed first fruit.",
  rules: [
    rule({ kind: "grid-step", intervalMs: 180 }, [{ kind: "video", attachmentId: videoId, detail: "Continuous grid movement" }]),
    rule({ kind: "body-growth", initialCells: 3, cellsPerFruit: 1 }, [{ kind: "image", attachmentId: imageId, detail: "Three cells before eating, four after" }]),
    rule({ kind: "fruit-respawn", activeFruit: 1, location: "empty-cell" }, [{ kind: "document", attachmentId: documentId, detail: "Immediately replace the fruit" }]),
  ],
  ending: { ...collect.ending, mode: "endless", win: null, losses: [{ kind: "wall-collision" }, { kind: "self-collision" }] },
};

describe("gameplay specification and preset coverage", () => {
  it("maps every frozen snake rule into planning and blocks missing checks for each core rule", () => {
    const plan = customPlanFromGameplay(snake);
    const ruleIds = [...snake.rules.map(({ id }) => id), snake.ending.id];
    expect(plan.acceptance.map(({ ruleId }) => ruleId)).toEqual(ruleIds);
    expect(plan.winCondition).toBeNull();
    for (const omitted of ["body-growth", "fruit-respawn", snake.ending.id]) {
      expect(missingGameplayChecks(ruleIds, {
        cases: ruleIds.filter((id) => id !== omitted).map((ruleId) => ({
          ruleId, steps: [{ action: "observe", key: null, repeats: 1, text: "Playing", result: null }],
        })),
      })).toEqual([omitted]);
    }
  });
  it("matches the pixel platformer and ordinary collection presets", () => {
    expect(matchGameplayPreset(gameplaySpecSchema.parse(platformer))).toEqual({ mode: "preset", preset: "platformer" });
    expect(matchGameplayPreset(gameplaySpecSchema.parse(collect))).toEqual({ mode: "preset", preset: "collect" });
  });

  it("keeps endless snake and score-based growth and respawn out of presets", () => {
    expect(matchGameplayPreset(gameplaySpecSchema.parse(snake))).toEqual({ mode: "custom" });
    for (const mechanic of snake.rules.slice(1)) {
      expect(matchGameplayPreset({ ...collect, rules: [...collect.rules, mechanic] })).toEqual({ mode: "custom" });
    }
  });

  it.each([
    { ...platformer, rules: [...platformer.rules.slice(0, 3), rule({ kind: "guardian-core", health: 6 })] },
    { ...platformer, rules: platformer.rules.filter(({ id }) => id !== "guardian-core") },
    { ...collect, ending: { ...collect.ending, losses: [{ kind: "fall" as const }] } },
    { ...collect, ending: { ...collect.ending, losses: [{ kind: "hazard" as const }, { kind: "time-limit" as const, seconds: 181 }] } },
    { ...collect, ending: { ...collect.ending, win: { kind: "score" as const, target: 9 } } },
  ])("requires support for the full parameter and mechanic combination", (spec) => {
    expect(matchGameplayPreset(gameplaySpecSchema.parse(spec))).toEqual({ mode: "custom" });
  });

  it("checks provenance for all modalities and refuses unrelated or mismatched attachments", () => {
    const attachments = [
      { kind: "document", id: documentId }, { kind: "image", id: imageId }, { kind: "video", id: videoId },
    ] as const;
    const spec = gameplaySpecSchema.parse(snake);
    expect(validateGameplaySources(spec, attachments)).toBe(spec);
    expect(() => validateGameplaySources(spec, attachments.slice(1))).toThrow(/unavailable source/);
    expect(() => validateGameplaySources(spec, [{ ...attachments[0], kind: "video" }, ...attachments.slice(1)])).toThrow(/unavailable source/);
  });

  it("asks for clarification before choosing a route when sources conflict", () => {
    const spec = gameplaySpecSchema.parse({
      ...snake,
      questions: [{ text: "Does reaching 8 points end the game?", sources: [
        idea, { kind: "document", attachmentId: documentId, detail: "The game ends at 8 points" },
      ] }],
    });
    expect(matchGameplayPreset(spec)).toEqual({ mode: "needs_clarification" });
  });

  it("rejects inconsistent end conditions and duplicate rule identifiers", () => {
    expect(gameplaySpecSchema.safeParse({ ...snake, ending: { ...snake.ending, win: collect.ending.win } }).success).toBe(false);
    expect(gameplaySpecSchema.safeParse({ ...snake, rules: [...snake.rules, snake.rules[0]] }).success).toBe(false);
  });
});
