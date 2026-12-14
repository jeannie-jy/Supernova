import { defineConfig, devices } from "@playwright/test";
import { fileURLToPath } from "node:url";

const host = "127.0.0.1";
const port = 3100;
const baseURL = `http://${host}:${port}`;

export default defineConfig({
  testDir: "./tests/e2e",
  use: {
    ...devices["Desktop Chrome"],
    baseURL,
    channel: process.env.SUPERNOVA_BROWSER_CHANNEL,
  },
  webServer: {
    command: `node node_modules/next/dist/bin/next start --hostname ${host} --port ${port}`,
    cwd: fileURLToPath(new URL("./apps/web/", import.meta.url)),
    url: baseURL,
  },
});
