import type { GameplaySpec } from "./gameplay-spec.js";

export function snakeVerification(spec: GameplaySpec) {
  const grid = spec.rules.find(({ mechanic }) => mechanic.kind === "grid-step");
  const growth = spec.rules.find(({ mechanic }) => mechanic.kind === "body-growth");
  const fruit = spec.rules.find(({ mechanic }) => mechanic.kind === "fruit-respawn");
  if (spec.ending.mode !== "endless" || grid?.mechanic.kind !== "grid-step" ||
      growth?.mechanic.kind !== "body-growth" || fruit?.mechanic.kind !== "fruit-respawn" ||
      fruit.mechanic.activeFruit !== 1 || fruit.mechanic.location !== "empty-cell") return undefined;
  return {
    gridId: grid.id, growthId: growth.id, fruitId: fruit.id, endingId: spec.ending.id,
    intervalMs: grid.mechanic.intervalMs, board: grid.mechanic.board,
    initialCells: growth.mechanic.initialCells, cellsPerFruit: growth.mechanic.cellsPerFruit,
    start: spec.controls.find(({ action }) => action === "start")?.input ?? "Enter",
    restart: spec.controls.find(({ action }) => action === "restart")?.input ?? "KeyR",
    wall: spec.ending.losses.some(({ kind }) => kind === "wall-collision"),
    self: spec.ending.losses.some(({ kind }) => kind === "self-collision"),
  };
}
