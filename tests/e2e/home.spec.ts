import { expect, test } from "@playwright/test";

test("the Supernova discovery page renders and the mobile menu opens", async ({ page }) => {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle("Supernova");
  const favicon = page.locator('head link[rel="icon"]');
  await expect(favicon).toHaveAttribute("href", /^\/icon\.png(?:\?|$)/);
  const iconUrl = await favicon.getAttribute("href");
  expect((await page.request.get(iconUrl!)).headers()["content-type"]).toContain("image/png");
  const brandMark = page.locator("header .brand-mark");
  await expect(brandMark).toHaveJSProperty("naturalWidth", 512);
  await expect(page.getByRole("heading", { name: "发现游戏" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "主导航" })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(brandMark).toHaveCSS("width", "28px");
  await page.getByText("菜单", { exact: true }).click();
  await expect(page.getByRole("navigation", { name: "移动导航" }).getByRole("link", { name: "创作" })).toBeVisible();
});
