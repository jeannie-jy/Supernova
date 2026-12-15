import { describe, expect, it } from "vitest";
import { generationDraftInputSchema, generationSnapshotSchema, protocolForMode } from "../src/generation-input";

const legacy = { idea: "Collect five coins", attachments: [] };

describe("generation input compatibility", () => {
  it("loads legacy drafts and snapshots as preset games", () => {
    expect(generationDraftInputSchema.parse(legacy)).toEqual({ ...legacy, mode: "preset" });
    expect(generationSnapshotSchema.parse(legacy)).toEqual({ ...legacy, mode: "preset", protocolVersion: 1 });
  });

  it("requires a matching stored protocol for custom jobs", () => {
    const custom = { ...legacy, mode: "custom" as const };
    expect(generationSnapshotSchema.safeParse(custom).success).toBe(false);
    expect(generationSnapshotSchema.safeParse({ ...custom, protocolVersion: 1 }).success).toBe(false);
    expect(generationSnapshotSchema.parse({ ...custom, protocolVersion: protocolForMode("custom") }))
      .toEqual({ ...custom, protocolVersion: 2 });
  });
});
