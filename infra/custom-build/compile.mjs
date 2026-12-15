import { buildCustomGame, CustomBuildError } from "../../packages/game-runtime/scripts/build-custom.mjs";

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
try {
  const input = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  const bundle = await buildCustomGame(input.files);
  process.stdout.write(bundle);
} catch (error) {
  process.stderr.write(error instanceof CustomBuildError ? error.message : "Build request is invalid.");
  process.exitCode = 1;
}
