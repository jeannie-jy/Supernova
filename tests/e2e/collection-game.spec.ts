import { createServer, type Server } from "node:http";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { packSample } from "../../packages/game-runtime/scripts/pack-sample.mjs";

let server: Server;
let url: string;

test.beforeAll(async () => {
  const directory = await mkdtemp(join(tmpdir(), "supernova-collection-"));
  const manifest = await packSample(directory);
  const files = new Map([manifest.entry, ...manifest.assets].map((asset) => [
    "/" + asset.path,
    { path: join(directory, asset.path), type: asset.mediaType },
  ]));
  const html = `<!doctype html>
<div id="game"></div><output id="score"></output><output id="result"></output>
<script type="module">
  import { start } from ${JSON.stringify("/" + manifest.entry.path)};
  start(document.querySelector("#game"), { coin: "/assets/coin.png" }, {
    ready: () => document.body.dataset.ready = "true",
    score: score => document.querySelector("#score").textContent = score,
    end: result => document.querySelector("#result").textContent = result
  });
</script>`;
  server = createServer(async (request, response) => {
    if (request.url === "/") {
      response.writeHead(200, { "Content-Type": "text/html" }).end(html);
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
  url = `http://127.0.0.1:${address.port}`;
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
