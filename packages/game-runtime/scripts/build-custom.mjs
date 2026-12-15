import { posix } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import ts from "typescript";

const root = fileURLToPath(new URL("../", import.meta.url));
const privatePath = /^(?:[a-zA-Z][a-zA-Z0-9_-]*\/)*[a-zA-Z][a-zA-Z0-9_-]*\.ts$/;
const blocked = new Set([
  "eval", "Function", "fetch", "XMLHttpRequest", "WebSocket", "EventSource",
  "Worker", "SharedWorker", "serviceWorker", "indexedDB", "localStorage", "sessionStorage",
  "globalThis", "window", "document", "navigator", "location", "parent", "opener", "top",
  "postMessage", "process", "require", "module", "constructor", "sendBeacon",
]);
const allowedImports = new Map([["phaser", "phaser"], ["@supernova/custom-runtime", "./src/custom-runtime.ts"]]);

export class CustomBuildError extends Error {}

export async function buildCustomGame(files, maxBytes = 4 * 1024 * 1024) {
  if (!Array.isArray(files) || files.length < 1 || files.length > 12) throw new CustomBuildError("Invalid file count.");
  const sources = new Map();
  let sourceBytes = 0;
  for (const { path, source } of files) {
    if (typeof path !== "string" || path.length > 120 || !privatePath.test(path) ||
        typeof source !== "string" || !source.length || sources.has(path)) {
      throw new CustomBuildError("Invalid source file.");
    }
    sourceBytes += Buffer.byteLength(source);
    if (sourceBytes > 128 * 1024) throw new CustomBuildError("Source size limit exceeded.");
    const parsed = ts.createSourceFile(path, source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
    function inspect(node) {
      const parentOption = ts.isIdentifier(node) && node.text === "parent" &&
        (ts.isPropertyAccessExpression(node.parent) || ts.isPropertyAssignment(node.parent) ||
          ts.isPropertySignature(node.parent)) && node.parent.name === node;
      if ((ts.isIdentifier(node) && blocked.has(node.text) &&
           !parentOption) ||
          node.kind === ts.SyntaxKind.ImportKeyword ||
          ts.isImportEqualsDeclaration(node) ||
          (ts.isElementAccessExpression(node) && ts.isStringLiteral(node.argumentExpression) && blocked.has(node.argumentExpression.text)) ||
          (ts.isMetaProperty(node) && node.keywordToken === ts.SyntaxKind.ImportKeyword)) {
        throw new CustomBuildError("Source uses an unavailable browser API.");
      }
      ts.forEachChild(node, inspect);
    }
    inspect(parsed);
    sources.set(path, source);
  }
  if (!sources.has("game.ts")) throw new CustomBuildError("Missing game.ts.");

  let result;
  try {
    result = await build({
      stdin: {
        contents: `import game from "supernova:game"; import { customGameEntry } from "./src/custom-runtime.ts";
          globalThis.supernovaStartCustomGame?.(customGameEntry(game));`,
        resolveDir: root,
      },
      bundle: true, platform: "browser", format: "esm", target: "es2022", minify: true,
      legalComments: "none", write: false, logLevel: "silent",
      plugins: [{
        name: "custom-sources",
        setup(plugin) {
          plugin.onResolve({ filter: /^supernova:game$/ }, () => ({ path: "game.ts", namespace: "custom" }));
          plugin.onResolve({ filter: /.*/, namespace: "custom" }, async (args) => {
            const target = allowedImports.get(args.path);
            if (target) return plugin.resolve(target, { resolveDir: root, kind: args.kind });
            if (/^\.\.?\//.test(args.path)) {
              const path = posix.normalize(posix.join(posix.dirname(args.importer), args.path));
              const local = path.endsWith(".ts") ? path : path + ".ts";
              if (sources.has(local)) return { path: local, namespace: "custom" };
            }
            return { errors: [{ text: "Unavailable dependency." }] };
          });
          plugin.onLoad({ filter: /.*/, namespace: "custom" }, ({ path }) => ({ contents: sources.get(path), loader: "ts" }));
        },
      }],
    });
  } catch (error) {
    const diagnostic = error.errors?.[0];
    const location = diagnostic?.location;
    const text = diagnostic?.text ?? "Unknown compiler error.";
    throw new CustomBuildError((location ? `Line ${location.line}: ` : "") + text.slice(0, 200));
  }
  const bundle = result.outputFiles[0].contents;
  if (bundle.length > maxBytes) throw new CustomBuildError("Bundle size limit exceeded.");
  return bundle;
}
