import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";

/** The password every end-to-end account signs up with. */
export const PASSWORD = "e2e-correct-horse-battery";

/** A new address for every run, so a test never meets an old account. */
export function newEmail() {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return `e2e-${id}@example.test`;
}

/**
 * The first link to `path` (such as `/api/auth/verify-email`) in the latest
 * email sent to `email`, read through the test-only `/api/test/mail`
 * endpoint. The app sends some emails in the background, so this polls
 * until one with such a link is there.
 */
export async function linkFromLatestEmail(
  request: APIRequestContext,
  email: string,
  path: string,
): Promise<string> {
  const escaped = path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`https?://\\S+${escaped}\\S*`);
  let link: string | undefined;
  await expect
    .poll(
      async () => {
        const response = await request.get(
          `/api/test/mail?to=${encodeURIComponent(email)}`,
        );
        if (!response.ok()) return undefined;
        const { text } = (await response.json()) as { text: string };
        link = text.match(pattern)?.[0];
        return link;
      },
      { message: `an email to ${email} with a ${path} link`, timeout: 15_000 },
    )
    .toBeTruthy();
  return link!;
}

/** Signs up on `/sign-up` and opens the emailed verification link. */
export async function signUpAndVerify(
  page: Page,
  request: APIRequestContext,
  { name, email }: { name: string; email: string },
) {
  await test.step("sign up", async () => {
    await page.goto("/sign-up");
    await page.getByLabel("Name").fill(name);
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.getByLabel("Confirm password").fill(PASSWORD);
    await page.getByRole("button", { name: "Create account" }).click();

    await expect(page).toHaveURL(/\/verify-email$/);
    await expect(
      page.getByRole("heading", { name: "Check your inbox" }),
    ).toBeVisible();
  });

  await test.step("open the verification link", async () => {
    const link = await linkFromLatestEmail(
      request,
      email,
      "/api/auth/verify-email",
    );
    expect(new URL(link).origin).toBe(new URL(page.url()).origin);

    await page.goto(link);

    await expect(page).toHaveURL(/\/verify-email\?status=verified$/);
    await expect(
      page.getByRole("heading", { name: "Email verified" }),
    ).toBeVisible();
  });
}

/**
 * Fills in the password form on `/sign-in` (the page must be open). The page
 * also has a "resend verification email" form and the sign-in link form, so
 * this uses the password form only.
 */
export async function signInWithPassword(page: Page, email: string) {
  const signIn = page.getByRole("button", { name: "Sign in", exact: true });
  const form = page.locator("form").filter({ has: signIn });
  await form.getByLabel("Email").fill(email);
  await form.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await signIn.click();
}

/** The header's account menu button, there only while signed in. */
export function accountMenu(page: Page) {
  return page.getByRole("button", { name: /account menu/ });
}

/**
 * Signs out from the account menu and checks that the session is gone on
 * the server too: the dashboard asks to sign in again.
 */
export async function signOut(page: Page) {
  const menu = accountMenu(page);
  await menu.click();
  await page.getByRole("button", { name: "Sign out" }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(menu).toHaveCount(0);

  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/sign-in/);
}
