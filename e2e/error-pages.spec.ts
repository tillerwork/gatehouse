import { expect, test } from "@playwright/test";

test("an unknown URL gets the app's 404 page", async ({ page }) => {
  const response = await page.goto("/this-page-does-not-exist");

  expect(response?.status()).toBe(404);
  await expect(
    page.getByRole("heading", { level: 1, name: "Page not found" }),
  ).toBeVisible();
  // The header from the root layout is still there.
  await expect(page.getByRole("link", { name: "Gatehouse" })).toBeVisible();

  const home = page.getByRole("link", { name: "Go to the home page" });
  await expect(home).toHaveAttribute("href", "/");
  // Signed out: no way to the dashboard is offered.
  await expect(
    page.getByRole("link", { name: "Go to your dashboard" }),
  ).toHaveCount(0);

  await home.click();
  await expect(page).toHaveURL(/\/$/);
});
