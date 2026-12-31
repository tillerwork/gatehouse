import { expect, test } from "@playwright/test";
import {
  accountMenu,
  linkFromLatestEmail,
  newEmail,
  signInWithPassword,
  signOut,
  signUpAndVerify,
} from "./helpers";

test("sign in with an emailed link, which works only once", async ({
  browser,
  page,
  request,
}) => {
  const email = newEmail();

  await signUpAndVerify(page, request, { name: "E2E Link Tester", email });

  await test.step("sign in with the password, then sign out", async () => {
    await page.goto("/sign-in");
    await signInWithPassword(page, email);
    await expect(page).toHaveURL(/\/dashboard$/);
    await signOut(page);
  });

  await test.step("ask for a sign-in link", async () => {
    await page.goto("/sign-in");
    const form = page.getByRole("form", { name: "Sign in without a password" });
    await form.getByLabel("Email").fill(email);
    await form.getByRole("button", { name: "Email me a sign-in link" }).click();

    await expect(form.getByRole("status")).toContainText("Check your inbox");
    await expect(form.getByRole("status")).toContainText(email);
  });

  const link = await test.step("read the link from the email", () =>
    linkFromLatestEmail(request, email, "/api/auth/magic-link/verify"));

  await test.step("open the link and land on the dashboard", async () => {
    expect(new URL(link).origin).toBe(new URL(page.url()).origin);

    await page.goto(link);

    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(
      page.getByRole("heading", { name: "Dashboard" }),
    ).toBeVisible();
    await expect(accountMenu(page)).toContainText("E2E Link Tester");
  });

  await test.step("open the same link again", async () => {
    // A fresh browser with no session, as if the link had been copied
    // elsewhere; signed-in browsers skip /sign-in.
    const other = await browser.newContext();
    try {
      const otherPage = await other.newPage();
      await otherPage.goto(link);

      await expect(otherPage).toHaveURL(
        /\/sign-in\?via=magic-link&error=INVALID_TOKEN$/,
      );
      await expect(
        otherPage.getByRole("alert").filter({
          hasText: "That sign-in link has expired or was already used.",
        }),
      ).toBeVisible();
      await expect(accountMenu(otherPage)).toHaveCount(0);

      // The used link did not sign this browser in.
      await otherPage.goto("/dashboard");
      await expect(otherPage).toHaveURL(/\/sign-in/);
    } finally {
      await other.close();
    }
  });
});
