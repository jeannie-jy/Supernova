import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const compiler = fileURLToPath(new URL("./compile.mjs", import.meta.url));
const maxRequest = 256 * 1024;
const maxOutput = 4 * 1024 * 1024;
let active = 0;

createServer(async (request, response) => {
  if (request.method === "GET" && request.url === "/health") return response.end("ok");
  if (request.method !== "POST" || request.url !== "/compile") {
    response.writeHead(404).end();
    return;
  }
  const length = Number(request.headers["content-length"]);
  if (!Number.isSafeInteger(length) || length < 1 || length > maxRequest) {
    response.writeHead(413).end();
    return;
  }
  if (active >= 2) {
    response.writeHead(503).end();
    return;
  }
  active++;
  let cwd;
  try {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    cwd = await mkdtemp("/tmp/game-build-");
    const result = await new Promise((resolve) => {
      const child = execFile(process.execPath, [compiler], {
        cwd, env: { PATH: "/usr/local/bin:/usr/bin:/bin", GOMAXPROCS: "2" }, timeout: 12_000,
        killSignal: "SIGKILL", maxBuffer: maxOutput, encoding: "buffer",
      }, (error, stdout, stderr) => resolve({ error, stdout, stderr }));
      child.stdin.on("error", () => {});
      child.stdin.end(Buffer.concat(chunks));
    });
    if (result.error) {
      const failed = result.error.code === 1;
      response.writeHead(failed ? 422 : 503, { "Content-Type": "application/json" })
        .end(JSON.stringify({ error: failed ? result.stderr.toString("utf8") : "Build execution limit exceeded." }));
    } else {
      response.writeHead(200, { "Content-Type": "application/octet-stream" }).end(result.stdout);
    }
  } catch {
    if (!response.headersSent) response.writeHead(503).end();
  } finally {
    if (cwd) await rm(cwd, { recursive: true, force: true });
    active--;
  }
}).listen(3004, "0.0.0.0");
