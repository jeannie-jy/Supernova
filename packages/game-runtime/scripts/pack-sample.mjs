import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { gameArtifactContractSchema, gameRulesSchema } from "@supernova/shared";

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

function checksum(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

export async function packSample(output, sample = "collection") {
  if (!Object.hasOwn(samples, sample)) throw new Error("Unknown game sample.");
  const { gameId, versionId } = samples[sample];
  const rules = gameRulesSchema.parse(JSON.parse(await readFile(join(packageRoot, "samples", sample + ".json"), "utf8")));
  const coin = await readFile(join(packageRoot, "samples/coin.png"));
  const bundle = await build({
    stdin: {
      contents: `
        import { mountGame } from "./src/runtime.ts";
        const rules = ${JSON.stringify(rules)};
        export function start(parent, assets, callbacks) {
          return mountGame(parent, rules, assets, callbacks);
        }
        globalThis.supernovaStartGame?.(start);
      `,
      resolveDir: packageRoot,
    },
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    minify: true,
    write: false,
  });
  const entry = bundle.outputFiles[0].contents;
  const manifest = gameArtifactContractSchema.parse({
    rules,
    manifest: {
      schemaVersion: 1,
      gameId,
      versionId,
      runtime: { id: "phaser", protocolVersion: 1 },
      entry: { path: "bundle/index.mjs", mediaType: "text/javascript", bytes: entry.length, sha256: checksum(entry) },
      assets: [{
        id: "coin", path: "assets/coin.png", mediaType: "image/png",
        bytes: coin.length, sha256: checksum(coin), required: true,
      }],
    },
  }).manifest;

  for (const [path, content] of [
    [manifest.entry.path, entry],
    [manifest.assets[0].path, coin],
    ["manifest.json", JSON.stringify(manifest, null, 2) + "\n"],
  ]) {
    const target = join(output, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  return manifest;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const sample = args[0] === "--platformer" ? "platformer" : "collection";
  if (sample === "platformer") args.shift();
  const output = resolve(args[0] ?? join(packageRoot, "dist", sample));
  await packSample(output, sample);
  console.log(output);
}
