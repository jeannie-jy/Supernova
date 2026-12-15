import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

const host = "http://127.0.0.1:18040";
const runtime = "http://127.0.0.1:18041";
const digest = (body) => createHash("sha256").update(body).digest("hex");
const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const { bundle, assets = [] } = JSON.parse(Buffer.concat(chunks).toString());
const entry = Buffer.from(bundle, "base64");
const resources = assets.map(({ id, bytes, mediaType }) => ({
  id, mediaType, body: Buffer.from(bytes, "base64"),
}));
const frameHtml = await readFile("/runtime/runner.html", "utf8");
const runner = await readFile("/runtime/runner.js", "utf8");
const start = {
  type: "start", protocolVersion: 2, parentOrigin: host, nonce: "checker",
  entry: runtime + "/game.mjs", sha256: digest(entry),
  assets: resources.map(({ id, body }) => ({
    id, url: runtime + "/asset/" + encodeURIComponent(id), required: true,
    sha256: digest(body), bytes: body.length,
  })),
};

const browser = await chromium.launch({ args: ["--disable-dev-shm-usage", "--disable-background-networking"] });
try {
  const context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 900, height: 700 } });
  const page = await context.newPage();
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === host && url.pathname === "/") return route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><script>
        window.fixture = { ready: false, result: null, error: null };
        window.addEventListener("load", () => {
          const channel = new MessageChannel();
          channel.port1.onmessage = ({ data }) => {
            if (data.nonce !== "checker") return;
            if (data.type === "ready") fixture.ready = true;
            if (data.type === "end") fixture.result = data.result;
            if (data.type === "error") fixture.error = data.reason ?? "load";
          };
          document.querySelector("iframe").contentWindow.postMessage(${JSON.stringify(start)}, "*", [channel.port2]);
        });
      </script><iframe sandbox="allow-scripts" src="${runtime}/runner.html" width="850" height="640"></iframe>`,
    });
    if (url.origin !== runtime) return route.abort();
    const headers = { "Access-Control-Allow-Origin": "*" };
    if (url.pathname === "/runner.html") return route.fulfill({ headers, contentType: "text/html", body: frameHtml });
    if (url.pathname === "/runner.js") return route.fulfill({ headers, contentType: "text/javascript", body: runner });
    if (url.pathname === "/game.mjs") return route.fulfill({ headers, contentType: "text/javascript", body: entry });
    const resource = resources.find(({ id }) => url.pathname === "/asset/" + encodeURIComponent(id));
    if (resource) return route.fulfill({ headers, contentType: resource.mediaType, body: resource.body });
    return route.abort();
  });
  await page.goto(host, { timeout: 4000 });
  await page.waitForFunction(() => globalThis.fixture.ready || globalThis.fixture.error, { timeout: 4000 });
  const observed = await page.evaluate(() => globalThis.fixture);
  process.stdout.write(JSON.stringify(observed.error || observed.result
    ? { passed: false, reason: observed.error ?? "ended_at_start" }
    : { passed: true, reason: null }));
} finally {
  await browser.close();
}
