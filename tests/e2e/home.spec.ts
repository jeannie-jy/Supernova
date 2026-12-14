import { expect, test } from "@playwright/test";

test("the Supernova home page renders", async ({ page }) => {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle("Supernova");
  await expect(page.getByRole("heading", { name: "Supernova" })).toBeVisible();
});
