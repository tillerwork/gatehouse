import { eq } from "drizzle-orm";
import {
  isValidElement,
  Suspense,
  type ReactElement,
  type ReactNode,
} from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  account as accountTable,
  invitation as invitationTable,
  member as memberTable,
  organization as organizationTable,
  passkey as passkeyTable,
  securityEvent as securityEventTable,
  session as sessionTable,
  user as userTable,
} from "@/lib/db/schema";
import type { TestDb } from "@/lib/db/test-utils";
import { SESSION_COOKIE_NAME } from "@/lib/session-policy";

// The protected layouts and pages run the real `requireSession()` against a
// PGlite database, so these tests prove the server-side check, not a mock.

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

const requestHeaders = vi.hoisted(() => ({ current: new Headers() }));
vi.mock("next/headers", () => ({
  headers: async () => requestHeaders.current,
}));

const testDb = vi.hoisted(() => ({ current: undefined as TestDb | undefined }));
vi.mock("@/lib/db", async () => {
  const { createTestDb } = await import("@/lib/db/test-utils");
  testDb.current = await createTestDb();
  return { db: testDb.current };
});

// Client components on these pages call `useRouter`, which needs a mounted
// App Router; `redirect` (used by `requireSession`) stays the real one.
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
vi.stubEnv("BETTER_AUTH_SECRET", "protected-routes-secret-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { default: DashboardLayout } = await import("./dashboard/layout");
const { default: DashboardPage } = await import("./dashboard/page");
const { default: SettingsLayout } = await import("./settings/layout");
const { default: SettingsPage } = await import("./settings/page");
const { default: SecuritySettingsPage } =
  await import("./settings/security/page");
const { default: ProfileSettingsPage } =
  await import("./settings/profile/page");
const { default: SessionsSettingsPage } =
  await import("./settings/sessions/page");
const { default: OrganizationsSettingsPage } =
  await import("./settings/organizations/page");
const { default: InvitationsLayout } = await import("./invitations/layout");
const { default: InvitationPage } = await import("./invitations/[id]/page");
const { default: DeviceLayout } = await import("./device/layout");
const { default: DevicePage } = await import("./device/page");
const { RequireSession } = await import("@/components/require-session");
const { createTestAuth, createTestSession } =
  await import("@/lib/auth-test-utils");

function database(): TestDb {
  if (!testDb.current) throw new Error("test database was not created");
  return testDb.current;
}

/** The URL a rejected `redirect()` call points to (from its digest). */
async function redirectTarget(promise: Promise<unknown>): Promise<string> {
  const error: unknown = await promise.then(
    () => {
      throw new Error("expected a redirect, but the call resolved");
    },
    (reason: unknown) => reason,
  );
  const digest = (error as { digest?: unknown }).digest;
  if (typeof digest !== "string" || !digest.startsWith("NEXT_REDIRECT;")) {
    throw error;
  }
  return digest.split(";")[2];
}

type GateProps = { callbackURL?: string; children: ReactNode };

/**
 * Finds the `RequireSession` gate in a layout's element tree and checks it
 * sits inside a `<Suspense>` boundary (Cache Components needs one around a
 * session read). Returns a function that runs the gate's server-side check.
 */
function sessionGate(tree: ReactNode): () => Promise<ReactNode> {
  let gate: ReactElement<GateProps> | undefined;
  function walk(node: ReactNode, insideSuspense: boolean) {
    if (Array.isArray(node)) {
      for (const child of node) walk(child, insideSuspense);
      return;
    }
    if (!isValidElement<{ children?: ReactNode }>(node)) return;
    if (node.type === RequireSession) {
      expect(insideSuspense, "RequireSession must be inside <Suspense>").toBe(
        true,
      );
      gate = node as ReactElement<GateProps>;
      return;
    }
    walk(node.props.children, insideSuspense || node.type === Suspense);
  }
  walk(tree, false);
  if (!gate) throw new Error("layout does not render <RequireSession>");
  const props = gate.props;
  return () => RequireSession(props);
}

const params = Promise.resolve({});
const routes = [
  {
    path: "/dashboard",
    layout: sessionGate(DashboardLayout({ children: <p>secret</p>, params })),
    page: () => DashboardPage(),
  },
  {
    path: "/settings",
    layout: sessionGate(SettingsLayout({ children: <p>secret</p>, params })),
    page: () => SettingsPage(),
  },
  {
    path: "/settings/security",
    layout: sessionGate(SettingsLayout({ children: <p>secret</p>, params })),
    page: () => SecuritySettingsPage(),
  },
  {
    path: "/settings/profile",
    layout: sessionGate(SettingsLayout({ children: <p>secret</p>, params })),
    page: () => ProfileSettingsPage(),
  },
  {
    path: "/settings/sessions",
    layout: sessionGate(SettingsLayout({ children: <p>secret</p>, params })),
    page: () => SessionsSettingsPage(),
  },
  {
    path: "/settings/organizations",
    layout: sessionGate(SettingsLayout({ children: <p>secret</p>, params })),
    page: () => OrganizationsSettingsPage(),
  },
];

beforeEach(() => {
  requestHeaders.current = new Headers();
});

afterAll(async () => {
  await testDb.current?.$client.close();
  vi.unstubAllEnvs();
});

describe.each(routes)("$path", ({ path, layout, page }) => {
  const signInURL = `/sign-in?callbackURL=${encodeURIComponent(path)}`;
  // Every page under /settings shares the layout, which returns to /settings.
  const layoutSignInURL = `/sign-in?callbackURL=${encodeURIComponent(
    path.startsWith("/settings") ? "/settings" : path,
  )}`;

  it("the layout redirects a signed-out visitor to sign in", async () => {
    await expect(redirectTarget(layout())).resolves.toBe(layoutSignInURL);
  });

  it("the page redirects a signed-out visitor too", async () => {
    await expect(redirectTarget(page())).resolves.toBe(signInURL);
  });

  it("a forged session cookie is redirected, not trusted", async () => {
    // Gets past the optimistic proxy check, which only looks for the cookie.
    requestHeaders.current = new Headers({
      cookie: `${SESSION_COOKIE_NAME}=made-up.forged-signature`,
    });

    await expect(redirectTarget(layout())).resolves.toBe(layoutSignInURL);
    await expect(redirectTarget(page())).resolves.toBe(signInURL);
  });

  it("an expired session is redirected", async () => {
    const login = await createTestSession(database());
    await database()
      .update(sessionTable)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(sessionTable.id, login.session.id));
    requestHeaders.current = login.headers;

    await expect(redirectTarget(layout())).resolves.toBe(layoutSignInURL);
    await expect(redirectTarget(page())).resolves.toBe(signInURL);
  });

  it("renders for a signed-in user", async () => {
    const login = await createTestSession(database(), {
      name: "Ada Lovelace",
      email: `ada-${crypto.randomUUID()}@example.test`,
    });
    requestHeaders.current = login.headers;

    const layoutHtml = renderToStaticMarkup(<>{await layout()}</>);
    const pageHtml = renderToStaticMarkup(await page());

    expect(layoutHtml).toContain("<p>secret</p>");
    expect(pageHtml).toMatch(/<h1[^>]*>/);
  });
});

describe("page content", () => {
  it("the dashboard greets the signed-in user", async () => {
    const login = await createTestSession(database(), {
      name: "Ada Lovelace",
      email: `ada-${crypto.randomUUID()}@example.test`,
    });
    requestHeaders.current = login.headers;

    const html = renderToStaticMarkup(await DashboardPage());

    expect(html).toContain("Dashboard");
    expect(html).toContain("Signed in as Ada Lovelace.");
  });

  it("the dashboard shows the profile and linked sign-in methods", async () => {
    const email = `ada-${crypto.randomUUID()}@example.test`;
    const login = await createTestSession(database(), {
      name: "Ada Lovelace",
      email,
      emailVerified: true,
    });
    await database().insert(accountTable).values({
      id: crypto.randomUUID(),
      accountId: login.user.id,
      providerId: "credential",
      userId: login.user.id,
      password: "hashed-password-value",
      updatedAt: new Date(),
    });
    requestHeaders.current = login.headers;

    const html = renderToStaticMarkup(await DashboardPage());

    expect(html).toContain(email);
    expect(html).toContain(">Verified<");
    expect(html).toContain(">AL<");
    expect(html).toMatch(
      /data-provider="credential"[^>]*>.*?Email and password.*?>Linked</,
    );
    expect(html).toContain("1 of 1 linked.");
    expect(html).toContain('href="/settings"');
    expect(html).not.toContain("hashed-password-value");
  });

  it("the dashboard has empty states for a bare account", async () => {
    const login = await createTestSession(database(), {
      name: "",
      email: `bare-${crypto.randomUUID()}@example.test`,
      emailVerified: false,
    });
    requestHeaders.current = login.headers;

    const html = renderToStaticMarkup(await DashboardPage());

    expect(html).toContain("No name on your profile yet.");
    expect(html).toContain(">Not verified<");
    expect(html).toContain(
      "No sign-in methods are linked to this account yet.",
    );
  });

  it("settings shows the signed-in user's email", async () => {
    const email = `ada-${crypto.randomUUID()}@example.test`;
    const login = await createTestSession(database(), { email });
    requestHeaders.current = login.headers;

    const html = renderToStaticMarkup(await SettingsPage());

    expect(html).toContain("Settings");
    expect(html).toContain(email);
  });

  it("settings links to the profile page", async () => {
    const login = await createTestSession(database(), {
      email: `ada-${crypto.randomUUID()}@example.test`,
    });
    requestHeaders.current = login.headers;

    const html = renderToStaticMarkup(await SettingsPage());

    expect(html).toContain('href="/settings/profile"');
  });

  it("profile settings show the current email and the change-email form", async () => {
    const email = `ada-${crypto.randomUUID()}@example.test`;
    const login = await createTestSession(database(), { email });
    requestHeaders.current = login.headers;

    const html = renderToStaticMarkup(await ProfileSettingsPage());

    expect(html).toContain("Profile");
    expect(html).toContain("Email address");
    expect(html).toContain(email);
    expect(html).toContain("New email address");
    expect(html).toContain("Change email");
  });

  it("profile settings start with the saved name and avatar", async () => {
    const login = await createTestSession(database(), {
      email: `ada-${crypto.randomUUID()}@example.test`,
      name: "Ada Lovelace",
      image: "https://avatars.example.test/ada.png",
    });
    requestHeaders.current = login.headers;

    const html = renderToStaticMarkup(await ProfileSettingsPage());

    expect(html).toContain("Name and avatar");
    expect(html).toContain('value="Ada Lovelace"');
    expect(html).toContain('value="https://avatars.example.test/ada.png"');
    expect(html).toContain("Save profile");
  });

  it("the dashboard shows the name and avatar saved from profile settings", async () => {
    const login = await createTestSession(database(), {
      email: `ada-${crypto.randomUUID()}@example.test`,
      name: "Ada Lovelace",
    });
    const { auth } = await import("@/lib/auth");
    await auth.api.updateUser({
      headers: login.headers,
      body: {
        name: "Ada King",
        image: "https://images.example.test/ada-king.png",
      },
    });
    requestHeaders.current = login.headers;

    const html = renderToStaticMarkup(await DashboardPage());

    expect(html).toContain("Signed in as Ada King.");
    expect(html).toContain('src="https://images.example.test/ada-king.png"');
    expect(html).not.toContain("Ada Lovelace");
  });

  it("settings links to two-factor authentication with its status", async () => {
    const login = await createTestSession(database(), {
      email: `ada-${crypto.randomUUID()}@example.test`,
    });
    requestHeaders.current = login.headers;

    const html = renderToStaticMarkup(await SettingsPage());

    expect(html).toContain('href="/settings/security"');
    expect(html).toContain("Off. Ask for a code from an app when you sign in.");
  });

  it("security settings offer to turn 2FA on to a user with a password", async () => {
    const login = await createTestSession(database(), {
      email: `ada-${crypto.randomUUID()}@example.test`,
    });
    await database().insert(accountTable).values({
      id: crypto.randomUUID(),
      accountId: login.user.id,
      providerId: "credential",
      userId: login.user.id,
      password: "hashed-password-value",
      updatedAt: new Date(),
    });
    requestHeaders.current = login.headers;

    const html = renderToStaticMarkup(await SecuritySettingsPage());

    expect(html).toContain("Two-factor authentication");
    expect(html).toMatch(/Status: <\/span><span>Off<\/span>/);
    expect(html).toContain("Turn on two-factor authentication");
  });

  it("security settings explain that 2FA needs a password", async () => {
    const login = await createTestSession(database(), {
      email: `oauth-${crypto.randomUUID()}@example.test`,
    });
    requestHeaders.current = login.headers;

    const html = renderToStaticMarkup(await SecuritySettingsPage());

    expect(html).not.toContain("Turn on two-factor authentication");
    expect(html).toContain("you sign in with GitHub or Google only");
  });

  it("security settings let a user with a password change it", async () => {
    const login = await createTestSession(database(), {
      email: `ada-${crypto.randomUUID()}@example.test`,
    });
    await database().insert(accountTable).values({
      id: crypto.randomUUID(),
      accountId: login.user.id,
      providerId: "credential",
      userId: login.user.id,
      password: "hashed-password-value",
      updatedAt: new Date(),
    });
    requestHeaders.current = login.headers;

    const html = renderToStaticMarkup(await SecuritySettingsPage());

    expect(html).toContain(">Password</h2>");
    expect(html).toContain('name="currentPassword"');
    expect(html).toContain("Change password");
    expect(html).toContain("Sign out of all other devices");
    expect(html).not.toContain('href="/forgot-password"');
  });

  it("security settings hide the password form from GitHub/Google-only users", async () => {
    const login = await createTestSession(database(), {
      email: `oauth-${crypto.randomUUID()}@example.test`,
    });
    requestHeaders.current = login.headers;

    const html = renderToStaticMarkup(await SecuritySettingsPage());

    expect(html).toContain(">Password</h2>");
    expect(html).not.toContain('name="currentPassword"');
    expect(html).not.toContain("Sign out of all other devices");
    expect(html).toContain("no password to change");
    expect(html).toContain('href="/forgot-password"');
  });

  it("security settings show 2FA as on, with codes and turn-off actions", async () => {
    const login = await createTestSession(database(), {
      email: `ada-${crypto.randomUUID()}@example.test`,
    });
    await database()
      .update(userTable)
      .set({ twoFactorEnabled: true })
      .where(eq(userTable.id, login.user.id));
    requestHeaders.current = login.headers;

    const html = renderToStaticMarkup(await SecuritySettingsPage());

    expect(html).toMatch(/Status: <\/span><span>On<\/span>/);
    expect(html).toContain("Make new backup codes");
    expect(html).toContain("Turn off two-factor authentication");
  });

  it("security settings list the user's passkeys, and only theirs", async () => {
    const other = await createTestSession(database(), {
      email: `other-${crypto.randomUUID()}@example.test`,
    });
    const login = await createTestSession(database(), {
      email: `ada-${crypto.randomUUID()}@example.test`,
    });
    for (const [userId, name] of [
      [login.user.id, "Work laptop"],
      [other.user.id, "Someone else's phone"],
    ]) {
      await database()
        .insert(passkeyTable)
        .values({
          id: crypto.randomUUID(),
          userId,
          name,
          publicKey: "public-key-bytes",
          credentialID: `credential-${crypto.randomUUID()}`,
          counter: 0,
          deviceType: "multiDevice",
          backedUp: true,
          createdAt: new Date("2026-12-26T17:30:00Z"),
        });
    }
    requestHeaders.current = login.headers;

    const html = renderToStaticMarkup(await SecuritySettingsPage());

    expect(html).toContain(">Passkeys</h2>");
    expect(html).toContain("Work laptop");
    expect(html).toContain("Dec 26, 2026, 5:30 PM UTC");
    expect(html).toContain("Delete the passkey Work laptop");
    expect(html).not.toContain("Someone else");
    expect(html).not.toContain("public-key-bytes");
  });

  it("security settings list the user's recent activity, and only theirs", async () => {
    const other = await createTestSession(database(), {
      email: `other-${crypto.randomUUID()}@example.test`,
    });
    const login = await createTestSession(database(), {
      email: `ada-${crypto.randomUUID()}@example.test`,
    });
    await database()
      .insert(securityEventTable)
      .values([
        {
          id: crypto.randomUUID(),
          userId: login.user.id,
          type: "sign_in",
          detail: "passkey",
          ipAddress: "203.0.113.7",
          device: "Firefox on Windows",
          createdAt: new Date("2026-12-28T08:00:00Z"),
        },
        {
          id: crypto.randomUUID(),
          userId: login.user.id,
          type: "two_factor_failed",
          createdAt: new Date("2026-12-29T10:15:00Z"),
        },
        {
          id: crypto.randomUUID(),
          userId: other.user.id,
          type: "password_changed",
          ipAddress: "198.51.100.99",
          createdAt: new Date("2026-12-29T11:00:00Z"),
        },
      ]);
    requestHeaders.current = login.headers;

    const html = renderToStaticMarkup(await SecuritySettingsPage());

    expect(html).toContain(">Recent activity</h2>");
    expect(html).toContain("Signed in with a passkey");
    expect(html).toContain("Firefox on Windows · 203.0.113.7");
    expect(html).toContain("Wrong two-factor code entered");
    expect(html.indexOf("Wrong two-factor code")).toBeLessThan(
      html.indexOf("Signed in with a passkey"),
    );
    expect(html).not.toContain("Password changed");
    expect(html).not.toContain("198.51.100.99");
  });

  it("security settings say when there is no activity yet", async () => {
    const login = await createTestSession(database(), {
      email: `ada-${crypto.randomUUID()}@example.test`,
    });
    requestHeaders.current = login.headers;

    const html = renderToStaticMarkup(await SecuritySettingsPage());

    expect(html).toContain("No security activity yet.");
  });

  it("security settings say when there are no passkeys yet", async () => {
    const login = await createTestSession(database(), {
      email: `ada-${crypto.randomUUID()}@example.test`,
    });
    requestHeaders.current = login.headers;

    const html = renderToStaticMarkup(await SecuritySettingsPage());

    expect(html).toContain(">Passkeys</h2>");
    expect(html).toContain("You have no passkeys yet.");
  });

  it("settings has a danger zone that asks a password user for both", async () => {
    const email = `ada-${crypto.randomUUID()}@example.test`;
    const login = await createTestSession(database(), { email });
    await database().insert(accountTable).values({
      id: crypto.randomUUID(),
      accountId: login.user.id,
      providerId: "credential",
      userId: login.user.id,
      password: "hashed-password-value",
      updatedAt: new Date(),
    });
    requestHeaders.current = login.headers;

    const html = renderToStaticMarkup(await SettingsPage());

    expect(html).toContain("Danger zone");
    expect(html).toContain(`Type ${email} to confirm`);
    expect(html).toContain('id="delete-account-password"');
    expect(html).toContain("Delete my account");
    expect(html).not.toContain("hashed-password-value");
  });

  it("settings danger zone needs no password from a GitHub/Google-only user", async () => {
    const email = `oauth-${crypto.randomUUID()}@example.test`;
    const login = await createTestSession(database(), { email });
    requestHeaders.current = login.headers;

    const html = renderToStaticMarkup(await SettingsPage());

    expect(html).toContain(`Type ${email} to confirm`);
    expect(html).not.toContain('id="delete-account-password"');
    expect(html).toContain("You sign in with GitHub or Google only");
  });

  it("settings links to the organizations page", async () => {
    const login = await createTestSession(database(), {
      email: `ada-${crypto.randomUUID()}@example.test`,
    });
    requestHeaders.current = login.headers;

    const html = renderToStaticMarkup(await SettingsPage());

    expect(html).toContain('href="/settings/organizations"');
  });

  it("the organizations page lists only the user's organizations, active one marked", async () => {
    const login = await createTestSession(database(), {
      email: `ada-${crypto.randomUUID()}@example.test`,
    });
    const stranger = await createTestSession(database(), {
      email: `eve-${crypto.randomUUID()}@example.test`,
    });
    const tag = crypto.randomUUID().slice(0, 8);
    const orgs = [
      { name: "Acme", owner: login.user.id, at: 1 },
      { name: "Globex", owner: login.user.id, at: 2 },
      { name: "Initech", owner: stranger.user.id, at: 3 },
    ].map(({ name, owner, at }) => ({
      id: crypto.randomUUID(),
      name,
      owner,
      slug: `${name.toLowerCase()}-${tag}`,
      createdAt: new Date(Date.UTC(2026, 0, at)),
    }));
    for (const org of orgs) {
      await database().insert(organizationTable).values({
        id: org.id,
        name: org.name,
        slug: org.slug,
        createdAt: org.createdAt,
      });
      await database().insert(memberTable).values({
        id: crypto.randomUUID(),
        organizationId: org.id,
        userId: org.owner,
        role: "owner",
        createdAt: org.createdAt,
      });
    }
    await database()
      .update(sessionTable)
      .set({ activeOrganizationId: orgs[1].id })
      .where(eq(sessionTable.id, login.session.id));
    requestHeaders.current = login.headers;

    const html = renderToStaticMarkup(await OrganizationsSettingsPage());

    expect(html).toContain("Organizations");
    expect(html.indexOf("Acme")).toBeLessThan(html.indexOf("Globex"));
    expect(html).not.toContain("Initech");
    expect(html).toMatch(/aria-current="true"[^]*?Globex[^]*?>Active</);
    expect(html).toContain('aria-label="Switch to Acme"');
    expect(html).not.toContain('aria-label="Switch to Globex"');
    expect(html).toContain("Create an organization");
    // An owner of the active organization can invite people to it.
    expect(html).toContain("Invite people to Globex");
    // ...and rename it or change its slug, starting from the saved values.
    expect(html).toContain("Organization details");
    expect(html).toContain(`value="${orgs[1].slug}"`);
  });

  it("the organizations page hides the invite and details forms from a plain member", async () => {
    const login = await createTestSession(database(), {
      email: `mo-${crypto.randomUUID()}@example.test`,
    });
    const orgId = crypto.randomUUID();
    await database()
      .insert(organizationTable)
      .values({
        id: orgId,
        name: "Hooli",
        slug: `hooli-${crypto.randomUUID().slice(0, 8)}`,
        createdAt: new Date(),
      });
    await database().insert(memberTable).values({
      id: crypto.randomUUID(),
      organizationId: orgId,
      userId: login.user.id,
      role: "member",
      createdAt: new Date(),
    });
    await database()
      .update(sessionTable)
      .set({ activeOrganizationId: orgId })
      .where(eq(sessionTable.id, login.session.id));
    requestHeaders.current = login.headers;

    const html = renderToStaticMarkup(await OrganizationsSettingsPage());

    expect(html).toContain("Hooli");
    expect(html).not.toContain("Invite people");
    expect(html).not.toContain("Organization details");
  });

  it("the organizations page invites a user without organizations to create one", async () => {
    const login = await createTestSession(database(), {
      email: `new-${crypto.randomUUID()}@example.test`,
    });
    requestHeaders.current = login.headers;

    const html = renderToStaticMarkup(await OrganizationsSettingsPage());

    expect(html).toContain("You are not in any organization yet.");
    expect(html).toContain("Create an organization");
  });

  it("settings links to the sessions page", async () => {
    const login = await createTestSession(database(), {
      email: `ada-${crypto.randomUUID()}@example.test`,
    });
    requestHeaders.current = login.headers;

    const html = renderToStaticMarkup(await SettingsPage());

    expect(html).toContain('href="/settings/sessions"');
  });

  it("the sessions page lists the user's sessions with this device marked", async () => {
    const current = await createTestSession(database(), {
      email: `ada-${crypto.randomUUID()}@example.test`,
    });
    const { test } = await createTestAuth(database()).$context;
    const phone = await test.login({ userId: current.user.id });
    const stranger = await createTestSession(database(), {
      email: `eve-${crypto.randomUUID()}@example.test`,
    });
    await database()
      .update(sessionTable)
      .set({
        userAgent:
          "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
      })
      .where(eq(sessionTable.id, phone.session.id));
    requestHeaders.current = current.headers;

    const html = renderToStaticMarkup(await SessionsSettingsPage());

    expect(html).toContain(
      "You are signed in on this device and 1 other session.",
    );
    expect(html.match(/data-session="current"/g)).toHaveLength(1);
    expect(html.match(/data-session="other"/g)).toHaveLength(1);
    expect(html).toContain("This device");
    expect(html).toContain("Safari on iOS");
    expect(html).toContain("Sign out all other sessions");
    expect(html).not.toContain(current.token);
    expect(html).not.toContain(phone.token);
    expect(html).not.toContain(stranger.session.id);
  });

  it("the sessions page asks an old session to sign in again", async () => {
    const login = await createTestSession(database(), {
      email: `ada-${crypto.randomUUID()}@example.test`,
    });
    await database()
      .update(sessionTable)
      .set({ createdAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000) })
      .where(eq(sessionTable.id, login.session.id));
    requestHeaders.current = login.headers;

    const html = renderToStaticMarkup(await SessionsSettingsPage());

    expect(html).toContain("sign out and sign in again");
    expect(html).not.toContain("data-session=");
  });
});

describe("/invitations/[id]", () => {
  /** An organization owned by a new user, with one pending invitation. */
  async function invitationFor(
    email: string,
    { expiresAt = new Date(Date.now() + 60 * 60 * 1000), role = "admin" } = {},
  ) {
    const owner = await createTestSession(database(), {
      email: `owner-${crypto.randomUUID()}@example.test`,
    });
    const orgId = crypto.randomUUID();
    await database()
      .insert(organizationTable)
      .values({
        id: orgId,
        name: "Acme Labs",
        slug: `acme-${crypto.randomUUID().slice(0, 8)}`,
        createdAt: new Date(),
      });
    await database().insert(memberTable).values({
      id: crypto.randomUUID(),
      organizationId: orgId,
      userId: owner.user.id,
      role: "owner",
      createdAt: new Date(),
    });
    const id = crypto.randomUUID();
    await database().insert(invitationTable).values({
      id,
      organizationId: orgId,
      email,
      role,
      status: "pending",
      expiresAt,
      inviterId: owner.user.id,
    });
    return { id, owner };
  }

  function page(id: string) {
    return InvitationPage({
      params: Promise.resolve({ id }),
      searchParams: Promise.resolve({}),
    });
  }

  it("the layout streams the page behind <Suspense>", () => {
    const tree = InvitationsLayout({ children: <p>invite</p>, params });
    expect(renderToStaticMarkup(tree)).toContain("<p>invite</p>");
  });

  it("redirects a signed-out visitor to sign in and back to the invitation", async () => {
    await expect(redirectTarget(page("inv-123"))).resolves.toBe(
      `/sign-in?callbackURL=${encodeURIComponent("/invitations/inv-123")}`,
    );
  });

  it("does not trust a forged session cookie", async () => {
    requestHeaders.current = new Headers({
      cookie: `${SESSION_COOKIE_NAME}=made-up.forged-signature`,
    });

    await expect(redirectTarget(page("inv-123"))).resolves.toBe(
      `/sign-in?callbackURL=${encodeURIComponent("/invitations/inv-123")}`,
    );
  });

  it("shows the recipient the organization, role and inviter, with Join and Decline", async () => {
    const email = `invitee-${crypto.randomUUID()}@example.test`;
    const login = await createTestSession(database(), { email });
    const { id, owner } = await invitationFor(email);
    requestHeaders.current = login.headers;

    const html = renderToStaticMarkup(await page(id));

    expect(html).toContain("Join Acme Labs");
    expect(html).toContain("as Admin");
    expect(html).toContain(owner.user.email);
    expect(html).toMatch(/<time dateTime="[^"]+">/);
    expect(html).toContain(">Decline<");
  });

  it("tells someone else nothing about the invitation", async () => {
    const invitedEmail = `invitee-${crypto.randomUUID()}@example.test`;
    const stranger = await createTestSession(database(), {
      email: `eve-${crypto.randomUUID()}@example.test`,
    });
    const { id } = await invitationFor(invitedEmail);
    requestHeaders.current = stranger.headers;

    const html = renderToStaticMarkup(await page(id));

    expect(html).toContain("This invitation is for someone else");
    expect(html).not.toContain("Acme Labs");
    expect(html).not.toContain(invitedEmail);
    expect(html).not.toContain(">Decline<");
  });

  it("refuses an expired invitation", async () => {
    const email = `late-${crypto.randomUUID()}@example.test`;
    const login = await createTestSession(database(), { email });
    const { id } = await invitationFor(email, {
      expiresAt: new Date(Date.now() - 1_000),
    });
    requestHeaders.current = login.headers;

    const html = renderToStaticMarkup(await page(id));

    expect(html).toContain("This invitation is no longer valid");
    expect(html).not.toContain("Acme Labs");
    expect(html).not.toContain(">Decline<");
  });

  it("refuses an invitation that does not exist", async () => {
    const login = await createTestSession(database(), {
      email: `ada-${crypto.randomUUID()}@example.test`,
    });
    requestHeaders.current = login.headers;

    const html = renderToStaticMarkup(await page("no-such-invitation"));

    expect(html).toContain("This invitation is no longer valid");
  });

  it("asks an unverified recipient to verify their email first", async () => {
    const email = `unverified-${crypto.randomUUID()}@example.test`;
    const login = await createTestSession(database(), {
      email,
      emailVerified: false,
    });
    const { id } = await invitationFor(email);
    requestHeaders.current = login.headers;

    const html = renderToStaticMarkup(await page(id));

    expect(html).toContain("Verify your email first");
    expect(html).not.toContain("Acme Labs");
    expect(html).not.toContain(">Decline<");
  });
});

describe("/device", () => {
  function page(searchParams: Record<string, string> = {}) {
    return DevicePage({
      params: Promise.resolve({}),
      searchParams: Promise.resolve(searchParams),
    });
  }

  it("the layout streams the page behind <Suspense>", () => {
    const tree = DeviceLayout({ children: <p>device</p>, params });
    expect(renderToStaticMarkup(tree)).toContain("<p>device</p>");
  });

  it("redirects a signed-out visitor to sign in and back with the code", async () => {
    requestHeaders.current = new Headers();

    await expect(
      redirectTarget(page({ user_code: "abcd-efgh" })),
    ).resolves.toBe(
      `/sign-in?callbackURL=${encodeURIComponent("/device?user_code=ABCDEFGH")}`,
    );
    await expect(redirectTarget(page())).resolves.toBe(
      `/sign-in?callbackURL=${encodeURIComponent("/device")}`,
    );
  });

  it("does not trust a forged session cookie", async () => {
    requestHeaders.current = new Headers({
      cookie: `${SESSION_COOKIE_NAME}=made-up.forged-signature`,
    });

    await expect(redirectTarget(page())).resolves.toBe(
      `/sign-in?callbackURL=${encodeURIComponent("/device")}`,
    );
  });

  it("shows a signed-in user the code form with the code filled in", async () => {
    const email = `device-${crypto.randomUUID()}@example.test`;
    const login = await createTestSession(database(), { email });
    requestHeaders.current = login.headers;

    const html = renderToStaticMarkup(await page({ user_code: "abcdefgh" }));

    expect(html).toContain("Sign in a device");
    expect(html).toContain('value="ABCD-EFGH"');
  });
});
