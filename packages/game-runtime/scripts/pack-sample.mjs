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
};

export async function packSample(output, sample = "collection") {
  if (!Object.hasOwn(samples, sample)) throw new Error("Unknown game sample.");
  const rules = JSON.parse(await readFile(join(packageRoot, "samples", sample + ".json"), "utf8"));
  const bytes = await readFile(join(packageRoot, "samples/coin.png"));
  return packGame(output, { ...samples[sample], rules, images: [{ id: "coin", bytes }] });
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const sample = args[0] === "--platformer" ? "platformer" : "collection";
  if (sample === "platformer") args.shift();
  const output = resolve(args[0] ?? join(packageRoot, "dist", sample));
  await packSample(output, sample);
  console.log(output);
}
