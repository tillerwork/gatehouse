import { expect, test, type APIRequestContext } from "@playwright/test";

const PASSWORD = "e2e-correct-horse-battery";

/** A new address for every run, so the test never meets an old account. */
function newEmail() {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return `e2e-${id}@example.test`;
}

/**
 * The verification link from the latest email sent to `email`, read through
 * the test-only `/api/test/mail` endpoint. Sign-up sends the email in the
 * background, so this polls until it is there.
 */
async function verificationLinkFor(
  request: APIRequestContext,
  email: string,
): Promise<string> {
  let link: string | undefined;
  await expect
    .poll(
      async () => {
        const response = await request.get(
          `/api/test/mail?to=${encodeURIComponent(email)}`,
        );
        if (!response.ok()) return undefined;
        const { text } = (await response.json()) as { text: string };
        link = text.match(/https?:\/\/\S+\/api\/auth\/verify-email\S*/)?.[0];
        return link;
      },
      { message: `a verification email to ${email}`, timeout: 15_000 },
    )
    .toBeTruthy();
  return link!;
}

test("sign up, verify the email, sign in, see the dashboard and sign out", async ({
  page,
  request,
}) => {
  const email = newEmail();

  await test.step("sign up", async () => {
    await page.goto("/sign-up");
    await page.getByLabel("Name").fill("E2E Tester");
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
    const link = await verificationLinkFor(request, email);
    expect(new URL(link).origin).toBe(new URL(page.url()).origin);

    await page.goto(link);

    await expect(page).toHaveURL(/\/verify-email\?status=verified$/);
    await expect(
      page.getByRole("heading", { name: "Email verified" }),
    ).toBeVisible();
  });

  await test.step("sign in", async () => {
    await page.getByRole("main").getByRole("link", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/sign-in$/);

    // The page also has a "resend verification email" form; use the
    // sign-in form only.
    const signIn = page.getByRole("button", { name: "Sign in", exact: true });
    const form = page.locator("form").filter({ has: signIn });
    await form.getByLabel("Email").fill(email);
    await form.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await signIn.click();
  });

  const accountMenu = page.getByRole("button", { name: /account menu/ });

  await test.step("see the dashboard", async () => {
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(
      page.getByRole("heading", { name: "Dashboard" }),
    ).toBeVisible();
    await expect(accountMenu).toContainText("E2E Tester");
  });

  await test.step("sign out", async () => {
    await accountMenu.click();
    await page.getByRole("button", { name: "Sign out" }).click();

    await expect(page).toHaveURL(/\/$/);
    await expect(accountMenu).toHaveCount(0);

    // The session is gone on the server too: the dashboard asks to sign in.
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/sign-in/);
  });
});
