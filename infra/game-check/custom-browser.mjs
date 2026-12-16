import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "playwright";
import { customGameChecks } from "/workspace/packages/shared/dist/index.js";
import { verifySnake } from "./snake-browser.mjs";

const host = "http://127.0.0.1:18040";
const runtime = "http://127.0.0.1:18041";
const digest = (body) => createHash("sha256").update(body).digest("hex");
const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const { bundle, assets = [], checks, endingMode = "finite", snake, cover, protocolVersion } = JSON.parse(Buffer.concat(chunks).toString());
const specification = checks === undefined ? undefined : customGameChecks.parse(checks);
const entry = Buffer.from(bundle, "base64");
const resources = assets.map(({ id, bytes, mediaType }) => ({
  id, mediaType, body: Buffer.from(bytes, "base64"),
}));
const frameHtml = await readFile("/runtime/runner.html", "utf8");
const runner = await readFile("/runtime/runner.js", "utf8");
const start = {
  type: "start", protocolVersion: cover ? protocolVersion : 2, parentOrigin: host, nonce: "checker",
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
  const useVirtualTime = specification?.cases.some(({ steps }) => steps.some(({ action }) => action === "wait"));
  if (snake || useVirtualTime) await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
  if (snake) {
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
  const game = frame.locator("#game");
  const failure = (reason, observation) => Object.assign(new Error(reason), { verificationFailure: true, observation });
  async function startFresh() {
    await page.goto(host, { timeout: 4000 });
    try {
      await page.waitForFunction(() => globalThis.fixture.ready || globalThis.fixture.error, undefined, { timeout: 4000 });
    } catch (error) {
      if (error.name === "TimeoutError") throw failure("load");
      throw error;
    }
    const observed = await state();
    if (observed.error) throw failure("load");
    if (observed.result) throw failure("ended_at_start");
  }
  async function startCase() {
    if (useVirtualTime) await page.clock.resume();
    await startFresh();
    if (useVirtualTime) await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 100));
  }
  async function click(target, step) {
    const control = target.kind === "button"
      ? game.getByRole("button", { name: target.name, exact: true })
      : game.locator("canvas");
    const bounds = await control.count() === 1 ? await control.boundingBox({ timeout: 600 }) : null;
    if (!bounds || bounds.width <= 0 || bounds.height <= 0 || !await control.isEnabled()) {
      throw failure("custom_expectation_failed", {
        step, expected: target.kind === "button" ? "clickable button " + target.name : "one clickable game canvas",
        actual: "target missing, disabled, or ambiguous",
      });
    }
    const x = target.kind === "canvas" ? target.x : 0.5;
    const y = target.kind === "canvas" ? target.y : 0.5;
    await page.mouse.click(bounds.x + bounds.width * x, bounds.y + bounds.height * y);
  }
  async function assertStep(step, index) {
    if (!step.text && !step.result) return;
    const text = step.text && game.getByText(step.text, { exact: true }).first();
    const deadline = Date.now() + 1200;
    let textVisible;
    let result;
    do {
      const observed = await state();
      if (observed.error) throw failure("load");
      result = observed.result ?? "playing";
      textVisible = !text || await text.isVisible();
      if (textVisible && (!step.result || result === step.result)) return;
      await sleep(25);
    } while (Date.now() < deadline);
    const expected = textVisible ? "game result " + step.result : "visible text " + step.text;
    const actual = textVisible ? "game result " + result : "expected text was not visible";
    throw failure("custom_expectation_failed", { step: index, expected, actual });
  }
  let ruleId;
  try {
    const capture = () => page.locator("iframe").screenshot({ timeout: 2000, type: "png" });
    const press = async (key, delay) => {
      const browserKey = key.startsWith("Key") ? key.slice(3).toLowerCase() : key.startsWith("Digit") ? key.slice(5) : key;
      await frame.locator("body").evaluate((body) => { body.tabIndex = 0; body.focus(); });
      await page.keyboard.press(browserKey, { delay });
    };
    if (snake || cover) await startFresh();
    let screenshot = snake ? await verifySnake({ page, frame, state, press, capture, startFresh, snake }) : undefined;
    if (cover) {
      await game.locator("canvas").first().waitFor({ timeout: 4000 });
      await frame.locator("body").evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      screenshot = await game.screenshot({ timeout: 2000, type: "png" });
    }
    if (specification) {
      if (snake && !useVirtualTime) await page.clock.resume();
      for (const testCase of specification.cases) {
        ruleId = testCase.ruleId;
        await startCase();
        for (const [index, step] of testCase.steps.entries()) {
          if (step.action === "restart") await startCase();
          if (step.action === "wait") await page.clock.runFor(step.waitMs);
          if (step.action === "click") await click(step.clickTarget, index + 1);
          if (step.action === "press") {
            for (let tap = 0; tap < step.repeats; tap++) await press(step.key, 80);
          }
          if (useVirtualTime && (step.action === "click" || step.action === "press")) await page.clock.runFor(32);
          await assertStep(step, index + 1);
          const evidenceState = endingMode === "endless" ? "playing" : "won";
          if (step.result === evidenceState && !screenshot && (endingMode === "finite" || step.action === "wait")) screenshot = await capture();
        }
      }
    }
    process.stdout.write(JSON.stringify({ passed: true, reason: null, screenshot: screenshot?.toString("base64") }));
  } catch (error) {
    if (!error.verificationFailure && !error.ruleId) throw error;
    process.stdout.write(JSON.stringify({
      passed: false, reason: error.verificationFailure ? error.message : "custom_expectation_failed",
      ruleId: error.ruleId ?? ruleId, observation: error.observation,
    }));
  }
} finally {
  await browser.close();
}
