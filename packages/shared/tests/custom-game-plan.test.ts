import { expect, it } from "vitest";
import { customGamePlanSchema, validateCustomGamePlan } from "../src/custom-game-plan";

const attachment = "a0000000-0000-4000-8000-000000000001";
const fixture = customGamePlanSchema.parse({
  title: "Ceiling Key", premise: "Flip gravity to retrieve the key.",
  unsupportedReason: null, controls: [{ key: "Space", action: "Flip gravity" }],
  scene: "Single room", initialState: "Player starts on the floor without a key.",
  rules: [{ id: "flip", trigger: "Press Space", transition: "Reverse gravity" }],
  winCondition: "Open the door with a key.", loseCondition: "Touch the spikes.",
  restart: "Return to the floor and clear the inventory.",
  materials: [{ attachmentId: attachment, purpose: "Key reference." }],
  acceptance: [{ ruleId: "flip", action: "Press Space", expected: "Player moves toward the ceiling." }],
});

it("requires owned material references and an acceptance check for every rule", () => {
  expect(validateCustomGamePlan(fixture, [attachment])).toBe(true);
  expect(validateCustomGamePlan(fixture, [])).toBe(false);
  expect(validateCustomGamePlan({ ...fixture, acceptance: [] }, [attachment])).toBe(false);
  expect(validateCustomGamePlan({ ...fixture, winCondition: null }, [attachment])).toBe(false);
});
