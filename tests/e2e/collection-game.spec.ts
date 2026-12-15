import { execFileSync } from "node:child_process";
import { createServer, type Server } from "node:http";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { fileURLToPath } from "node:url";

let server: Server;
let url: string;
let platformUrl: string;
let beaconUrl: string;

test.beforeAll(async () => {
  const directory = await mkdtemp(join(tmpdir(), "supernova-collection-"));
  const pack = fileURLToPath(new URL("../../packages/game-runtime/scripts/pack-sample.mjs", import.meta.url));
  const files = new Map();
  for (const name of ["collection", "platformer", "beacon"]) {
    const output = join(directory, name);
    const args = name === "collection" ? [output] : [`--${name}`, output];
    execFileSync(process.execPath, [pack, ...args]);
    const manifest = JSON.parse(await readFile(join(output, "manifest.json"), "utf8"));
    for (const asset of [manifest.entry, ...manifest.assets]) {
      files.set(`/${name}/${asset.path}`, { path: join(directory, name, asset.path), type: asset.mediaType });
    }
  }
  const html = (name: string) => `<!doctype html>
<style>body { margin: 0 } #game { width: 100%; height: 75vh }</style>
<div id="game"></div><output id="score"></output><output id="result"></output>
<script type="module">
  import { start } from ${JSON.stringify(`/${name}/bundle/index.mjs`)};
  globalThis.sampleGame = start(document.querySelector("#game"), {
    ${name === "beacon" ? '"beacon-sky": "/beacon/assets/beacon-sky.png"' : `coin: "/${name}/assets/coin.png"`}
  }, {
    ready: () => {
      document.body.dataset.ready = "true";
      document.querySelector("#result").textContent = "";
    },
    score: score => document.querySelector("#score").textContent = score,
    end: result => document.querySelector("#result").textContent = result
  });
</script>`;
  server = createServer(async (request, response) => {
    if (request.url === "/collection" || request.url === "/platformer" || request.url === "/beacon") {
      response.writeHead(200, { "Content-Type": "text/html" }).end(html(request.url.slice(1)));
      return;
    }
    const file = files.get(request.url ?? "");
    if (!file) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { "Content-Type": file.type }).end(await readFile(file.path));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Sample server failed to bind");
  const origin = `http://127.0.0.1:${address.port}`;
  url = origin + "/collection";
  platformUrl = origin + "/platformer";
  beaconUrl = origin + "/beacon";
});

test("follows the player over gaps and requires the guardian core to finish", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 520 });
  await page.goto(beaconUrl);
  await expect(page.locator("body")).toHaveAttribute("data-ready", "true");
  const scene = () => page.evaluate(() => {
    const game = (globalThis as typeof globalThis & { sampleGame: {
      scene: { getAt(index: number): { player: { x: number; y: number }; enemyHealth: number; hasCore: boolean;
        backdrop: { tilePositionX: number }; cameras: { main: { scrollX: number } } } };
    } }).sampleGame.scene.getAt(0);
    return { x: game.player.x, y: game.player.y, cameraX: game.cameras.main.scrollX,
      backgroundX: game.backdrop.tilePositionX, enemyHealth: game.enemyHealth, hasCore: game.hasCore };
  });
  const approach = async (x: number) => {
    await expect.poll(async () => (await scene()).x, { intervals: [18, 25] }).toBeGreaterThan(x);
  };
  await expect.poll(async () => (await scene()).y).toBeCloseTo(204, 0);
  await page.keyboard.down("ArrowRight");
  await approach(213);
  await page.keyboard.press("Space");
  await expect.poll(async () => (await scene()).y, { intervals: [25] }).toBeLessThan(185);
  await approach(477);
  await expect.poll(async () => (await scene()).cameraX).toBeGreaterThan(100);
  const moving = await scene();
  expect(moving.backgroundX).toBeGreaterThan(0);
  expect(moving.backgroundX).toBeLessThan(moving.cameraX);
  await page.keyboard.press("Space");
  await approach(769);
  await page.keyboard.up("ArrowRight");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(800);
  await expect(page.locator("#result")).toBeEmpty();
  for (const health of [2, 1, 0]) {
    await expect.poll(async () => {
      await page.keyboard.press("j");
      return (await scene()).enemyHealth;
    }, { intervals: [310] }).toBe(health);
  }
  await page.keyboard.down("ArrowRight");
  await expect.poll(async () => (await scene()).hasCore).toBe(true);
  await expect(page.locator("#result")).toHaveText("won");
  await page.keyboard.up("ArrowRight");
  await page.keyboard.press("r");
  await expect(page.locator("#result")).toBeEmpty();
  await expect.poll(async () => (await scene()).hasCore).toBe(false);
});

test.afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
});

test("moves the player and wins only after collecting the target score", async ({ page }) => {
  const sprite = page.waitForResponse((response) =>
    response.url() === url + "/assets/coin.png" && response.ok(),
  );
  await page.goto(url);
  await sprite;
  await expect(page.locator("body")).toHaveAttribute("data-ready", "true");
  const playerAtStart = () => page.locator("canvas").evaluate((canvas: HTMLCanvasElement) => {
    const [r, g, b] = canvas.getContext("2d")!.getImageData(38, 90, 1, 1).data;
    return [r, g, b];
  });
  expect(await playerAtStart()).toEqual([86, 228, 204]);
  await page.keyboard.down("ArrowRight");
  await expect.poll(playerAtStart).not.toEqual([86, 228, 204]);
  await expect(page.locator("#score")).toHaveText("1");
  await page.keyboard.up("ArrowRight");
  await expect(page.locator("#result")).toHaveText("");
  await page.keyboard.down("ArrowRight");
  await expect(page.locator("#result")).toHaveText("won");
  await page.keyboard.up("ArrowRight");
  await expect(page.locator("#score")).toHaveText("2");
});

test("loses when the player collides with a hazard", async ({ page }) => {
  await page.goto(url);
  await expect(page.locator("body")).toHaveAttribute("data-ready", "true");
  await page.keyboard.down("ArrowUp");
  await expect(page.locator("#result")).toHaveText("lost");
  await page.keyboard.up("ArrowUp");
  await expect(page.locator("#score")).toHaveText("0");
});

test("jumps across the gap and wins only upon reaching the platformer goal", async ({ page }) => {
  await page.goto(platformUrl);
  await expect(page.locator("body")).toHaveAttribute("data-ready", "true");
  const position = () => page.locator("canvas").evaluate((canvas: HTMLCanvasElement) => {
    const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] === 86 && data[i + 1] === 228 && data[i + 2] === 204) {
        return { x: i / 4 % canvas.width + 12, y: Math.floor(i / 4 / canvas.width) + 12 };
      }
    }
    return { x: -1, y: -1 };
  });
  await expect.poll(async () => Math.abs((await position()).y - 132)).toBeLessThanOrEqual(2);
  await page.keyboard.down("ArrowRight");
  await expect.poll(async () => (await position()).x).toBeGreaterThan(59);
  await page.keyboard.press("Space");
  await expect.poll(async () => {
    const { y } = await position();
    return y >= 0 && y < 105;
  }, { intervals: [30] }).toBe(true);
  await expect.poll(async () => (await position()).x).toBeGreaterThan(154);
  await page.keyboard.up("ArrowRight");
  await expect.poll(async () => Math.abs((await position()).y - 118)).toBeLessThanOrEqual(2);
  await expect(page.locator("#result")).toHaveText("");
  await page.keyboard.down("ArrowRight");
  await expect(page.locator("#result")).toHaveText("won");
  await page.keyboard.up("ArrowRight");
});

test("loses when falling and restarts at the initial platform", async ({ page }) => {
  await page.goto(platformUrl);
  await expect(page.locator("body")).toHaveAttribute("data-ready", "true");
  await page.keyboard.down("ArrowRight");
  await expect(page.locator("#result")).toHaveText("lost");
  await page.keyboard.up("ArrowRight");
  await page.keyboard.press("r");
  await expect(page.locator("#result")).toHaveText("");
  await expect.poll(() => page.locator("canvas").evaluate((canvas: HTMLCanvasElement) => {
    const pixel = canvas.getContext("2d")!.getImageData(38, 132, 1, 1).data;
    return [...pixel];
  })).toEqual([86, 228, 204, 255]);
});
