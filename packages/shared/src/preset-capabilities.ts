import type { GameplaySpec } from "./gameplay-spec.js";

export const presetCapabilityVersion = 1;

type Mechanic = GameplaySpec["rules"][number]["mechanic"];
type Control = GameplaySpec["controls"][number];
type Capability = {
  required: readonly Mechanic["kind"][];
  optional: readonly Mechanic["kind"][];
  controls: Partial<Record<Control["action"], readonly string[]>>;
  win: NonNullable<GameplaySpec["ending"]["win"]>["kind"];
};

const horizontal = { left: ["ArrowLeft"], right: ["ArrowRight"], restart: ["host"] };
const fourWay = { ...horizontal, up: ["ArrowUp"], down: ["ArrowDown"] };

export const presetCapabilities = {
  collect: {
    required: ["four-way-movement", "fixed-collectibles"],
    optional: ["static-hazards"],
    controls: fourWay,
    win: "score",
  },
  survive: {
    required: ["four-way-movement", "static-hazards"],
    optional: [],
    controls: fourWay,
    win: "survive",
  },
  platformer: {
    required: ["horizontal-movement", "gravity-jump"],
    optional: ["scrolling-camera", "guardian-core"],
    controls: { ...horizontal, restart: ["host", "KeyR"], jump: ["Space", "ArrowUp"], attack: ["KeyJ"] },
    win: "reach-goal",
  },
} as const satisfies Record<string, Capability>;

export type PresetName = keyof typeof presetCapabilities;

function covers(spec: GameplaySpec, preset: PresetName) {
  const profile: Capability = presetCapabilities[preset];
  const mechanics = new Set(spec.rules.map(({ mechanic }) => mechanic.kind));
  if (mechanics.size !== spec.rules.length ||
      !profile.required.every((kind) => mechanics.has(kind)) ||
      [...mechanics].some((kind) => !profile.required.includes(kind) && !profile.optional.includes(kind))) {
    return false;
  }
  if (!spec.controls.every(({ action, input }) => {
    const code = /^[a-z]$/i.test(input) ? "Key" + input.toUpperCase() : input;
    return profile.controls[action]?.includes(code);
  }) ||
      (spec.controls.some(({ action }) => action === "attack") && !mechanics.has("guardian-core"))) {
    return false;
  }

  const { win, losses } = spec.ending;
  if (!win || win.kind !== profile.win || new Set(losses.map(({ kind }) => kind)).size !== losses.length) return false;
  const hazard = losses.some(({ kind }) => kind === "hazard");
  if (hazard !== mechanics.has("static-hazards")) return false;
  if (preset === "platformer" && !(losses.length === 1 && losses[0].kind === "fall")) return false;
  if (preset === "survive" && !(losses.length === 1 && hazard)) return false;
  if (preset === "collect" && !losses.every((loss) =>
    loss.kind === "hazard" || (loss.kind === "time-limit" && loss.seconds <= 180))) return false;
  if ((win.kind === "score" && win.target > 100) || (win.kind === "survive" && win.seconds > 180)) return false;

  return spec.rules.every(({ mechanic }) => {
    switch (mechanic.kind) {
      case "gravity-jump": return mechanic.gaps === null || mechanic.gaps <= 3;
      case "guardian-core": return mechanic.health <= 5;
      case "fixed-collectibles":
        return mechanic.pointsEach === 1 && (mechanic.count === null ||
          (win.kind === "score" && mechanic.count >= win.target && mechanic.count <= 100));
      default: return true;
    }
  });
}

export type GameplayRoute =
  | { mode: "preset"; preset: PresetName }
  | { mode: "custom" }
  | { mode: "needs_clarification" }
  | { mode: "unsupported" };

export function matchGameplayPreset(spec: GameplaySpec): GameplayRoute {
  if (spec.questions.length) return { mode: "needs_clarification" };
  if (spec.format !== "single-player-2d") return { mode: "unsupported" };
  const presets: PresetName[] = ["collect", "survive", "platformer"];
  for (const preset of presets) {
    if (covers(spec, preset)) return { mode: "preset", preset };
  }
  return { mode: "custom" };
}
