import { expect, test } from "@playwright/test";
import {
  accountMenu,
  newEmail,
  signInWithPassword,
  signOut,
  signUpAndVerify,
} from "./helpers";

test("sign up, verify the email, sign in, see the dashboard and sign out", async ({
  page,
  request,
}) => {
  const email = newEmail();

  await signUpAndVerify(page, request, { name: "E2E Tester", email });

  await test.step("sign in", async () => {
    await page.getByRole("main").getByRole("link", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/sign-in$/);
    await signInWithPassword(page, email);
  });

  await test.step("see the dashboard", async () => {
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(
      page.getByRole("heading", { name: "Dashboard" }),
    ).toBeVisible();
    await expect(accountMenu(page)).toContainText("E2E Tester");
  });

  await test.step("sign out", async () => {
    await signOut(page);
  });
});
