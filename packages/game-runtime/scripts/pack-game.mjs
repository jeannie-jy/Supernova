import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { gameArtifactContractSchema, gameRulesSchema } from "@supernova/shared";

const packageRoot = fileURLToPath(new URL("../", import.meta.url));

function checksum(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

export async function packGame(output, { gameId, versionId, rules: input, images }) {
  const rules = gameRulesSchema.parse(input);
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
      assets: images.map(({ id, bytes }) => ({
        id, path: `assets/${id}.png`, mediaType: "image/png",
        bytes: bytes.length, sha256: checksum(bytes), required: true,
      })),
    },
  }).manifest;

  for (const [path, content] of [
    [manifest.entry.path, entry],
    ...manifest.assets.map(({ path }, index) => [path, images[index].bytes]),
    ["manifest.json", JSON.stringify(manifest, null, 2) + "\n"],
  ]) {
    const target = join(output, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  return manifest;
}
