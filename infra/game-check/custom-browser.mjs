import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { customGameChecks } from "/workspace/packages/shared/dist/index.js";
import { verifySnake } from "./snake-browser.mjs";

const host = "http://127.0.0.1:18040";
const runtime = "http://127.0.0.1:18041";
const digest = (body) => createHash("sha256").update(body).digest("hex");
const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const { bundle, assets = [], checks, endingMode = "finite", snake } = JSON.parse(Buffer.concat(chunks).toString());
const specification = checks === undefined ? undefined : customGameChecks.parse(checks);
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
  if (snake) {
    await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
    await page.addInitScript(() => {
      let seed = 20261215;
      Math.random = () => {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
        return seed / 4294967296;
      };
    });
  }
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === host && url.pathname === "/") return route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><script>
        window.fixture = { ready: false, result: null, error: null, score: 0 };
        window.addEventListener("load", () => {
          const channel = new MessageChannel();
          fixture.channel?.close();
          fixture.ready = false;
          fixture.result = null;
          fixture.error = null;
          fixture.channel = channel.port1;
          channel.port1.onmessage = ({ data }) => {
            if (data.nonce !== "checker") return;
            if (data.type === "ready") fixture.ready = true;
            if (data.type === "end") fixture.result = data.result;
            if (data.type === "score" && Number.isFinite(data.score)) fixture.score = data.score;
            if (data.type === "restart") { fixture.result = null; fixture.score = 0; }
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
  const state = () => page.evaluate(() => {
    const { ready, result, error, score } = globalThis.fixture;
    return { ready, result, error, score };
  });
  const frame = page.frameLocator("iframe");
  async function startFresh() {
    await page.goto(host, { timeout: 4000 });
    await page.waitForFunction(() => globalThis.fixture.ready || globalThis.fixture.error, undefined, { timeout: 4000 });
    const observed = await state();
    if (observed.error || observed.result) throw new Error("ended_at_start");
  }
  let ruleId;
  try {
    await startFresh();
    const capture = () => page.locator("iframe").screenshot({ timeout: 2000, type: "png" });
    const press = async (key, delay) => {
      const browserKey = key.startsWith("Key") ? key.slice(3).toLowerCase() : key;
      await frame.locator("body").evaluate((body) => { body.tabIndex = 0; body.focus(); });
      await page.keyboard.press(browserKey, { delay });
    };
    let screenshot = snake ? await verifySnake({ page, frame, state, press, capture, startFresh, snake }) : undefined;
    if (specification) {
      if (snake) {
        await page.clock.resume();
        await startFresh();
      }
      for (const [index, testCase] of specification.cases.entries()) {
        ruleId = testCase.ruleId;
        if (index) await startFresh();
        for (const step of testCase.steps) {
          if (step.action === "restart") await startFresh();
          if (step.action === "wait") await page.waitForTimeout(step.waitMs);
          if (step.action === "press") {
            for (let tap = 0; tap < step.repeats; tap++) await press(step.key, 80);
          }
          if (step.text) await frame.locator("#game").getByText(step.text, { exact: true }).first().waitFor({ timeout: 1200 });
          if (step.result) {
            await page.waitForFunction((result) => (globalThis.fixture.result ?? "playing") === result,
              step.result, { timeout: 1200 });
          }
          const evidenceState = endingMode === "endless" ? "playing" : "won";
          if (step.result === evidenceState && !screenshot && (endingMode === "finite" || step.action === "wait")) screenshot = await capture();
        }
      }
    }
    process.stdout.write(JSON.stringify({ passed: true, reason: null, screenshot: screenshot?.toString("base64") }));
  } catch (error) {
    process.stdout.write(JSON.stringify({
      passed: false, reason: error.message === "ended_at_start" ? "ended_at_start" : "custom_expectation_failed",
      ruleId: error.ruleId ?? ruleId,
    }));
  }
} finally {
  await browser.close();
}
