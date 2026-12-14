import type { GameManifest, GameRules } from "@supernova/shared";

export function packGame(output: string, options: {
  gameId: string;
  versionId: string;
  rules: GameRules;
  images: { id: string; bytes: Uint8Array }[];
}): Promise<GameManifest>;
