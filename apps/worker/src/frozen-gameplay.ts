import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { matchGameplayPreset, type frozenGameplaySchema } from "@supernova/shared";
import type { z } from "zod";

type FrozenGameplay = z.infer<typeof frozenGameplaySchema>;

export const frozenGameplay = new AsyncLocalStorage<FrozenGameplay | undefined>();

export function verifiedGameplay(input: FrozenGameplay) {
  const { sha256, spec, preset, capabilityVersion } = input;
  if (createHash("sha256").update(JSON.stringify(spec)).digest("hex") !== sha256) return false;
  if (capabilityVersion !== 1) return false;
  const route = matchGameplayPreset(spec);
  return route.mode === "preset" ? preset === route.preset : route.mode === "custom" && preset === null;
}
