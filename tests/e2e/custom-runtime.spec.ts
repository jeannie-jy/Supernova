import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

const runtimeRoot = new URL("../../packages/game-runtime/", import.meta.url);
const runtimeOrigin = "http://127.0.0.1:18041";
const fixtureOrigin = "http://127.0.0.1:18040";
const { build } = createRequire(new URL("package.json", runtimeRoot))("esbuild") as typeof import("../../packages/game-runtime/node_modules/esbuild");

test.beforeEach(async ({ page }) => {
  const runner = new URL("../../infra/runtime/public/", import.meta.url);
  const result = await build({
    stdin: {
      contents: `
        import { customGameEntry } from "./src/custom-runtime.ts";
        globalThis.supernovaStartCustomGame(customGameEntry((host) => {
          const image = document.createElement("img");
          image.src = host.asset("coin");
          image.alt = "Reference coin";
          host.parent.append(image);
          try { host.parent.dataset.hostAccess = String(Boolean(parent.document)); }
          catch { host.parent.dataset.hostAccess = "blocked"; }
          Promise.allSettled([
            fetch("${fixtureOrigin}/probe"),
            fetch("${runtimeOrigin}/unregistered.png"),
          ]).then((requests) => {
            host.parent.dataset.network = requests.every(({ status }) => status === "rejected") ? "blocked" : "allowed";
          });
          window.addEventListener("keydown", (event) => {
            if (event.code === "Space") host.end("won");
          });
          host.ready();
        }));
      `,
      resolveDir: fileURLToPath(runtimeRoot),
    },
    format: "esm", bundle: true, write: false,
  });
  const bundle = result.outputFiles[0].text;
  const sha = createHash("sha256").update(bundle).digest("hex");
  const coin = await readFile(new URL("samples/coin.png", runtimeRoot));
  const coinDigest = createHash("sha256").update(coin).digest("hex");
  const runnerHtml = await readFile(new URL("runner.html", runner), "utf8");
  const runnerJs = await readFile(new URL("runner.js", runner), "utf8");
  await page.route(runtimeOrigin + "/**", async (route) => {
    const files: Record<string, [string, Buffer | string]> = {
      "/runner.html": ["text/html", runnerHtml],
      "/runner.js": ["text/javascript", runnerJs],
      "/game.mjs": ["text/javascript", bundle],
      "/coin.png": ["image/png", coin],
    };
    const file = files[new URL(route.request().url()).pathname];
    if (!file) return route.fulfill({ status: 404, headers: { "Access-Control-Allow-Origin": "*" } });
    return route.fulfill({ contentType: file[0], body: file[1], headers: { "Access-Control-Allow-Origin": "*" } });
  });
  await page.route(fixtureOrigin + "/**", (route) => route.fulfill({
    contentType: "text/html",
    body: `<!doctype html><main><button id="restart">Restart</button><output></output></main>
      <script>
        const output = document.querySelector("output");
        const options = new URLSearchParams(location.search);
        function boot() {
          output.textContent = "";
          document.querySelector("iframe")?.remove();
          const frame = document.createElement("iframe");
          frame.sandbox = "allow-scripts";
          frame.src = "${runtimeOrigin}/runner.html";
          frame.onload = () => {
            const channel = new MessageChannel();
            const nonce = crypto.randomUUID?.() ?? String(Math.random());
            channel.port1.onmessage = ({data}) => {
              if (data.nonce === nonce) output.textContent = data.result ?? data.reason ?? data.type;
            };
            frame.contentWindow.postMessage({
              type: "start", protocolVersion: Number(options.get("protocol") ?? 2), nonce,
              parentOrigin: options.has("wrongOrigin") ? "${runtimeOrigin}" : location.origin,
              entry: "${runtimeOrigin}/game.mjs", sha256: "${sha}",
              assets: [{ id: "coin", url: "${runtimeOrigin}/" + (options.has("missing") ? "missing.png" : "coin.png"),
                required: true, sha256: "${coinDigest}", bytes: ${coin.length} }],
            }, "*", [channel.port2]);
            frame.dataset.started = "true";
          };
          document.querySelector("main").append(frame);
        }
        document.querySelector("#restart").onclick = boot;
        boot();
      </script>`,
  }));
});

test("loads a custom module with a registered asset, accepts keyboard input and restarts fresh", async ({ page }) => {
  await page.goto(fixtureOrigin);
  await expect(page.locator("output")).toHaveText("ready");
  await expect(page.frameLocator("iframe").locator("#game")).toHaveAttribute("data-host-access", "blocked");
  await expect(page.frameLocator("iframe").locator("#game")).toHaveAttribute("data-network", "blocked");
  await page.frameLocator("iframe").getByRole("img", { name: "Reference coin" }).click();
  await page.keyboard.press("Space");
  await expect(page.locator("output")).toHaveText("won");
  await page.getByRole("button", { name: "Restart" }).click();
  await expect(page.locator("output")).toHaveText("ready");
});

test("rejects a missing required resource in the runtime", async ({ page }) => {
  await page.goto(fixtureOrigin + "/?missing");
  await expect(page.locator("output")).toHaveText("asset");
});

test("ignores unsupported protocols and mismatched message origins", async ({ page }) => {
  for (const query of ["protocol=3", "wrongOrigin"]) {
    await page.goto(fixtureOrigin + "/?" + query);
    await expect(page.locator("iframe")).toHaveAttribute("data-started", "true");
    await expect(page.frameLocator("iframe").locator("#game")).toBeAttached();
    await expect(page.locator("output")).toHaveText("");
    await expect(page.frameLocator("iframe").locator("img")).toHaveCount(0);
  }
});
