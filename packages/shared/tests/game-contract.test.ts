import { describe, expect, it } from "vitest";
import { gameArtifactContractSchema, gameRulesSchema, manifestSchema } from "../src/game-contract";

const coin = {
  id: "coin", path: "assets/coin.webp", mediaType: "image/webp",
  bytes: 40, sha256: "a".repeat(64), required: true,
};
const manifest = {
  schemaVersion: 1, gameId: "game_01", versionId: "version_03",
  runtime: { id: "phaser", protocolVersion: 1 },
  entry: { path: "bundle/index.mjs", mediaType: "text/javascript", bytes: 10, sha256: "b".repeat(64) },
  assets: [coin],
};
const platformer = {
  schemaVersion: 1, mode: "platformer", world: { width: 800, height: 600 },
  player: { x: 50, y: 350, speed: 160 }, gravity: 650, jumpSpeed: 320,
  ground: { x: 0, y: 420, width: 800, height: 40 },
  platforms: [{ x: 100, y: 300, width: 120, height: 30 }],
  fallBelow: 640, goal: { x: 680, y: 390, width: 30, height: 30, assetId: "coin" },
};

describe("game artifact contract", () => {
  it("accepts a platformer and a top-down collection game", () => {
    expect(gameArtifactContractSchema.safeParse({ manifest, rules: platformer }).success).toBe(true);
    expect(gameArtifactContractSchema.safeParse({
      manifest,
      rules: {
        schemaVersion: 1, mode: "top-down", world: { width: 480, height: 320 },
        player: { x: 50, y: 50, speed: 150 },
        collectibles: [{ x: 100, y: 100, points: 1, assetId: "coin" }],
        hazards: [], win: { type: "score", target: 1 },
      },
    }).success).toBe(true);
  });

  it("rejects duplicate IDs and duplicate paths", () => {
    expect(manifestSchema.safeParse({ ...manifest, assets: [coin, { ...coin, path: "assets/other.webp" }] }).success).toBe(false);
    expect(manifestSchema.safeParse({ ...manifest, assets: [coin, { ...coin, id: "other" }] }).success).toBe(false);
  });

  it("rejects missing rule references and invalid platform physics", () => {
    expect(gameArtifactContractSchema.safeParse({
      manifest: { ...manifest, assets: [] }, rules: platformer,
    }).success).toBe(false);
    expect(gameRulesSchema.safeParse({ ...platformer, gravity: 0 }).success).toBe(false);
  });

  it.each(["assets/../coin.webp", "assets//coin.webp", "https://example.test/coin.webp"])(
    "rejects out-of-directory or malformed paths such as %s", (path) => {
      expect(manifestSchema.safeParse({ ...manifest, assets: [{ ...coin, path }] }).success).toBe(false);
    },
  );

  it("rejects unknown protocol versions and invalid digests", () => {
    expect(manifestSchema.safeParse({ ...manifest, schemaVersion: 2 }).success).toBe(false);
    expect(manifestSchema.safeParse({ ...manifest, runtime: { ...manifest.runtime, protocolVersion: 2 } }).success).toBe(false);
    expect(manifestSchema.safeParse({ ...manifest, schemaVersion: 3, runtime: { ...manifest.runtime, protocolVersion: 3 } }).success).toBe(false);
    expect(manifestSchema.safeParse({ ...manifest, entry: { ...manifest.entry, sha256: "unknown" } }).success).toBe(false);
  });

  it("accepts a matched v2 manifest and keeps preset rules on v1", () => {
    const custom = { ...manifest, schemaVersion: 2, runtime: { ...manifest.runtime, protocolVersion: 2 } };
    expect(manifestSchema.safeParse(custom).success).toBe(true);
    expect(gameArtifactContractSchema.safeParse({ manifest: custom, rules: platformer }).success).toBe(false);
  });
});
