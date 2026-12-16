import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";
import { packGame } from "/workspace/packages/game-runtime/scripts/pack-game.mjs";

const maxBodyBytes = 40 * 1024 * 1024;
const customBrowserTimeoutMs = 90_000;
const origin = "http://game-check.invalid";
const html = '<!doctype html><meta charset="utf-8"><style>html,body,#game{width:100%;height:100%;margin:0}#game{display:flow-root}canvas{display:block}</style><div id="game"></div>';
let busy = false;
let customBusy = false;

async function verifyCustom(input) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["/app/custom-browser.mjs"], {
      detached: true, stdio: ["pipe", "pipe", "ignore"],
    });
    const failed = { passed: false, reason: "browser_test_failed" };
    let output = "";
    const deadline = setTimeout(() => {
      if (child.pid) {
        try { process.kill(-child.pid, "SIGKILL"); } catch {}
      }
    }, customBrowserTimeoutMs);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      output += chunk;
      if (output.length > 4_000_000 && child.pid) {
        try { process.kill(-child.pid, "SIGKILL"); } catch {}
      }
    });
    child.stdin.on("error", () => {});
    child.on("error", () => {
      clearTimeout(deadline);
      resolve(failed);
    });
    child.on("close", (code) => {
      clearTimeout(deadline);
      if (code !== 0) return resolve(failed);
      try { resolve(JSON.parse(output)); } catch { resolve(failed); }
    });
    child.stdin.end(JSON.stringify(input));
  });
}

async function verify({ assets, rules, plan }) {
  const directory = await mkdtemp("/tmp/game-check-");
  try {
    const manifest = await packGame(directory, {
      gameId: "checker",
      versionId: "candidate",
      rules,
      images: assets.map(({ id, png }) => ({ id, bytes: Buffer.from(png, "base64") })),
    });
    const entry = await readFile(join(directory, manifest.entry.path));
    return await verifyBrowser({ entry, assets, rules, plan });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function verifyBrowser({ entry, assets, rules, plan }) {
  const browser = await chromium.launch({
    args: ["--disable-dev-shm-usage", "--disable-background-networking"],
  });
  try {
    const context = await browser.newContext({ serviceWorkers: "block" });
    const page = await context.newPage();
    await page.setViewportSize({ width: 850, height: 500 });
    const images = new Map(assets.map(({ id, png }) => ["/assets/" + id + ".png", png]));
    await context.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: html });
      if (url.pathname === "/entry.mjs") return route.fulfill({
        contentType: "text/javascript", body: entry,
      });
      const image = images.get(url.pathname);
      if (image) return route.fulfill({ contentType: "image/png", body: Buffer.from(image, "base64") });
      return route.abort();
    });
    page.setDefaultTimeout(4_000);
    await page.goto(origin, { timeout: 4_000 });
    await page.evaluate(async (ids) => {
      const module = await import("/entry.mjs");
      const state = { ready: false, score: 0, result: null };
      globalThis.fixture = state;
      state.game = module.start(document.querySelector("#game"),
        Object.fromEntries(ids.map((id) => [id, "/assets/" + id + ".png"])), {
          ready: () => { state.ready = true; },
          score: (score) => { state.score = score; },
          end: (result) => { state.result = result; },
        });
    }, assets.map(({ id }) => id));
    await page.waitForFunction(() => globalThis.fixture?.ready);
    if (await page.evaluate(() => globalThis.fixture.result)) return "ended_at_start";
    if (plan.mode === "collect" && rules.mode === "top-down") {
      for (let index = 0; index < plan.win; index++) {
        const point = rules.collectibles[index];
        if (!point) return "score_target_unreachable";
        await page.evaluate(({ x, y }) => {
          const scene = globalThis.fixture.game.scene.getAt(0);
          scene.player.body.reset(x, y);
        }, point);
        await page.waitForFunction((score) =>
          globalThis.fixture.score >= score || globalThis.fixture.result !== null, index + 1);
        const result = await page.evaluate(() => globalThis.fixture.result);
        if (index + 1 < plan.win && result === "won") return "won_before_target";
        if (result === "lost") return "score_target_unreachable";
      }
      await page.waitForFunction(() => globalThis.fixture.result === "won");
    } else if (plan.mode === "platformer" && rules.mode === "platformer") {
      if (rules.pixelPalette) return await verifyPixelPlatformer(page, rules);
      await page.evaluate(({ x, y, width, height }) => {
        const scene = globalThis.fixture.game.scene.getAt(0);
        scene.player.body.reset(x + width / 2, y + height / 2);
      }, rules.goal);
      await page.waitForFunction(() => globalThis.fixture.result === "won");
    } else if (plan.mode === "survive" && rules.mode === "top-down") {
      await page.evaluate((seconds) => {
        const scene = globalThis.fixture.game.scene.getAt(0);
        scene.time.timeScale = Math.max(1, seconds * 2);
      }, plan.win);
      await page.waitForFunction(() => globalThis.fixture.result === "won");
    } else {
      return "game_mode_mismatch";
    }
    return { screenshot: (await page.locator("#game").screenshot({ type: "png" })).toString("base64") };
  } finally {
    await browser.close();
  }
}

async function verifyPixelPlatformer(page, rules) {
  const walkTo = async (x) => {
    await page.waitForFunction((target) => {
      const { player } = globalThis.fixture.game.scene.getAt(0);
      return player.x >= target || globalThis.fixture.result;
    }, x, { polling: "raf", timeout: 5500 });
    if (await page.evaluate(() => globalThis.fixture.result === "lost")) throw new Error("Player fell before reaching target");
  };
  try {
    await page.waitForFunction(() => globalThis.fixture.game.scene.getAt(0).player.body.blocked.down);
    await page.keyboard.down("ArrowRight");
    let floor = rules.ground;
    for (const next of rules.platforms) {
      await walkTo(floor.x + floor.width - 34);
      await page.keyboard.press("Space");
      await page.waitForFunction(() => globalThis.fixture.game.scene.getAt(0).player.body.velocity.y < -100);
      await walkTo(next.x + 33);
      floor = next;
    }
    const rendered = await page.evaluate(() => {
      const { actor, backdrop, cameras } = globalThis.fixture.game.scene.getAt(0);
      const { scrollWidth, scrollHeight, clientWidth, clientHeight } = document.documentElement;
      return Boolean(actor && backdrop && cameras.main.scrollX > 0 &&
        backdrop.tilePositionX > 0 && backdrop.tilePositionX < cameras.main.scrollX &&
        scrollWidth <= clientWidth + 1 && scrollHeight <= clientHeight + 1);
    });
    if (!rendered) return "platform_not_reachable";
    if (rules.guardian) {
      await walkTo(rules.guardian.x - 45);
      await page.keyboard.up("ArrowRight");
      for (let remaining = rules.guardian.health - 1; remaining >= 0; remaining--) {
        await page.waitForFunction(() => {
          const scene = globalThis.fixture.game.scene.getAt(0);
          return scene.time.now >= scene.attackUntil;
        });
        await page.keyboard.press("j");
        await page.waitForFunction((health) => globalThis.fixture.game.scene.getAt(0).enemyHealth === health, remaining);
      }
      await page.keyboard.down("ArrowRight");
      await page.waitForFunction(() => globalThis.fixture.game.scene.getAt(0).hasCore);
    }
    await page.waitForFunction(() => globalThis.fixture.result === "won");
    await page.keyboard.up("ArrowRight");
    const screenshot = (await page.locator("#game").screenshot({ type: "png" })).toString("base64");
    await page.keyboard.press("r");
    await page.waitForFunction((x) => {
      const scene = globalThis.fixture.game.scene.getAt(0);
      return Math.abs(scene.player.x - x) < 3 && !scene.hasCore && !scene.ended;
    }, rules.player.x);
    await page.evaluate(() => { globalThis.fixture.result = null; });
    await page.keyboard.down("ArrowRight");
    await page.waitForFunction(() => globalThis.fixture.result === "lost", undefined, { timeout: 4000 });
    return { screenshot };
  } catch {
    return "platform_not_reachable";
  } finally {
    await page.keyboard.up("ArrowRight");
  }
}

createServer({ requestTimeout: 15_000 }, async (request, response) => {
  const reply = (status, body) => response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
  const cover = request.url === "/capture-cover";
  const custom = cover || request.url === "/test-custom";
  if (request.method !== "POST" || (!custom && request.url !== "/test")) return reply(404, {});
  if (custom ? customBusy : busy) return reply(503, {});
  const size = Number(request.headers["content-length"]);
  if (!Number.isSafeInteger(size) || size <= 0 || size > maxBodyBytes) return reply(413, {});
  if (custom) customBusy = true;
  else busy = true;
  let deadline;
  try {
    const chunks = [];
    let received = 0;
    for await (const chunk of request) {
      received += chunk.length;
      if (received > size) return reply(413, {});
      chunks.push(chunk);
    }
    const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (cover && ![1, 2].includes(data.protocolVersion)) return reply(400, {});
    if (custom) return reply(200, await verifyCustom({ ...data, cover }));
    const reason = await Promise.race([
      verify(data),
      new Promise((_, reject) => {
        deadline = setTimeout(() => {
          reject(new Error("Game validation timed out"));
          setTimeout(() => process.exit(1), 250).unref();
        }, 18_000);
      }),
    ]);
    reply(200, typeof reason === "object" ? { passed: true, reason: null, ...reason } : { passed: false, reason });
  } catch {
    reply(200, { passed: false, reason: "browser_test_failed" });
  } finally {
    clearTimeout(deadline);
    if (custom) customBusy = false;
    else busy = false;
  }
}).listen(3003, "0.0.0.0");
