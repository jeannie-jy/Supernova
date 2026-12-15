import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { packGame } from "./pack-game.mjs";

const packageRoot = fileURLToPath(new URL("../", import.meta.url));
const samples = {
  collection: {
    gameId: "20000000-0000-4000-8000-000000000001",
    versionId: "50000000-0000-4000-8000-000000000001",
  },
  platformer: {
    gameId: "20000000-0000-4000-8000-000000000002",
    versionId: "50000000-0000-4000-8000-000000000002",
  },
  beacon: {
    gameId: "20000000-0000-4000-8000-000000000003",
    versionId: "50000000-0000-4000-8000-000000000003",
  },
};

export async function packSample(output, sample = "collection", edition = samples[sample]) {
  if (!Object.hasOwn(samples, sample)) throw new Error("Unknown game sample.");
  const rules = JSON.parse(await readFile(join(packageRoot, "samples", sample + ".json"), "utf8"));
  const id = sample === "beacon" ? "beacon-sky" : "coin";
  const bytes = await readFile(join(packageRoot, "samples", id + ".png"));
  return packGame(output, { ...edition, rules, images: [{ id, bytes }] });
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const sample = args[0]?.startsWith("--") ? args.shift().slice(2) : "collection";
  const output = resolve(args[0] ?? join(packageRoot, "dist", sample));
  await packSample(output, sample);
  console.log(output);
}
