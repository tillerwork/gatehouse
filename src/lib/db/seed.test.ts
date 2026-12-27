import { hashPassword } from "better-auth/crypto";
import { count, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { account, member, organization, user } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/lib/db/test-utils";
import { createMemoryMailer } from "@/lib/mail/memory";
import { validateOrganizationSlug } from "@/lib/organizations";
import { passwordPolicy } from "@/lib/password-policy";
import {
  checkSeedTarget,
  DEMO_MEMBER_ROLE,
  demoData,
  formatSeedResult,
  type SeedResult,
  seedDemoData,
} from "./seed";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
vi.stubEnv("BETTER_AUTH_SECRET", "seed-test-secret-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { createAuth } = await import("@/lib/auth");

async function tableCounts(db: TestDb) {
  const [[users], [accounts], [organizations], [members]] = await Promise.all([
    db.select({ n: count() }).from(user),
    db.select({ n: count() }).from(account),
    db.select({ n: count() }).from(organization),
    db.select({ n: count() }).from(member),
  ]);
  return {
    users: users.n,
    accounts: accounts.n,
    organizations: organizations.n,
    members: members.n,
  };
}

describe("demo data", () => {
  it("uses a password the password policy accepts", () => {
    expect(demoData.password.length).toBeGreaterThanOrEqual(
      passwordPolicy.minLength,
    );
    expect(demoData.password.length).toBeLessThanOrEqual(
      passwordPolicy.maxLength,
    );
  });

  it("uses an organization slug the app accepts", () => {
    expect(validateOrganizationSlug(demoData.organization.slug)).toBe(
      undefined,
    );
  });
});

describe("seedDemoData on an empty database", () => {
  let db: TestDb;
  let result: SeedResult;
  const hashedPasswords: string[] = [];

  beforeAll(async () => {
    db = await createTestDb();
    result = await seedDemoData(db, {
      hashPassword: (password) => {
        hashedPasswords.push(password);
        return hashPassword(password);
      },
    });
  });

  afterAll(async () => {
    await db.$client.close();
  });

  it("creates every record", () => {
    expect(result.owner.created).toBe(true);
    expect(result.member.created).toBe(true);
    expect(result.organization.created).toBe(true);
    expect(result.ownerMembership.created).toBe(true);
    expect(result.memberMembership.created).toBe(true);
  });

  it("hashes the password once", () => {
    expect(hashedPasswords).toEqual([demoData.password]);
  });

  it("creates verified users with the default app role", async () => {
    const rows = await db
      .select({
        email: user.email,
        name: user.name,
        emailVerified: user.emailVerified,
        role: user.role,
        banned: user.banned,
      })
      .from(user)
      .orderBy(user.email);
    expect(rows).toEqual([
      {
        email: demoData.owner.email,
        name: demoData.owner.name,
        emailVerified: true,
        role: "user",
        banned: false,
      },
      {
        email: demoData.member.email,
        name: demoData.member.name,
        emailVerified: true,
        role: "user",
        banned: false,
      },
    ]);
  });

  it("stores only a password hash on a credential account", async () => {
    const rows = await db
      .select({
        userId: account.userId,
        accountId: account.accountId,
        providerId: account.providerId,
        password: account.password,
      })
      .from(account);
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.providerId).toBe("credential");
      expect(row.accountId).toBe(row.userId);
      expect(row.password).toBeTruthy();
      expect(row.password).not.toContain(demoData.password);
    }
  });

  it("creates the organization with the owner and a member", async () => {
    const [org] = await db
      .select()
      .from(organization)
      .where(eq(organization.id, result.organization.id));
    expect(org).toMatchObject(demoData.organization);

    const members = await db
      .select({ userId: member.userId, role: member.role })
      .from(member)
      .where(eq(member.organizationId, org.id));
    expect(members).toHaveLength(2);
    expect(members).toEqual(
      expect.arrayContaining([
        { userId: result.owner.id, role: "owner" },
        { userId: result.member.id, role: DEMO_MEMBER_ROLE },
      ]),
    );
  });

  it("lets both demo users sign in through Better Auth", async () => {
    const auth = createAuth(db, { mailer: createMemoryMailer() });
    for (const { email } of [demoData.owner, demoData.member]) {
      const signedIn = await auth.api.signInEmail({
        body: { email, password: demoData.password },
      });
      expect(signedIn.user.email).toBe(email);
      expect(signedIn.token).toBeTruthy();
    }
  });

  it("shows the owner the demo organization", async () => {
    const auth = createAuth(db, { mailer: createMemoryMailer() });
    const { headers } = await auth.api.signInEmail({
      body: { email: demoData.owner.email, password: demoData.password },
      returnHeaders: true,
    });
    const cookie = headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    const organizations = await auth.api.listOrganizations({
      headers: new Headers({ cookie }),
    });
    expect(organizations.map((org) => org.slug)).toEqual([
      demoData.organization.slug,
    ]);
  });
});

describe("seedDemoData run twice", () => {
  let db: TestDb;

  beforeAll(async () => {
    db = await createTestDb();
  });

  afterAll(async () => {
    await db.$client.close();
  });

  it("adds nothing the second time and returns the same records", async () => {
    const first = await seedDemoData(db, { hashPassword });
    const before = await tableCounts(db);
    const [ownerAccountBefore] = await db
      .select({ password: account.password })
      .from(account)
      .where(eq(account.userId, first.owner.id));

    const hashSpy = vi.fn(hashPassword);
    const second = await seedDemoData(db, { hashPassword: hashSpy });

    expect(await tableCounts(db)).toEqual(before);
    expect(before).toEqual({
      users: 2,
      accounts: 2,
      organizations: 1,
      members: 2,
    });
    expect(second).toEqual({
      owner: { id: first.owner.id, created: false },
      member: { id: first.member.id, created: false },
      organization: { id: first.organization.id, created: false },
      ownerMembership: { id: first.ownerMembership.id, created: false },
      memberMembership: { id: first.memberMembership.id, created: false },
    });
    expect(hashSpy).not.toHaveBeenCalled();

    const [ownerAccountAfter] = await db
      .select({ password: account.password })
      .from(account)
      .where(eq(account.userId, first.owner.id));
    expect(ownerAccountAfter).toEqual(ownerAccountBefore);
  });

  it("stays consistent when two runs start at once", async () => {
    await Promise.all([
      seedDemoData(db, { hashPassword }),
      seedDemoData(db, { hashPassword }),
    ]);
    expect(await tableCounts(db)).toEqual({
      users: 2,
      accounts: 2,
      organizations: 1,
      members: 2,
    });
  });
});

describe("seedDemoData with some data already there", () => {
  let db: TestDb;

  beforeAll(async () => {
    db = await createTestDb();
  });

  afterAll(async () => {
    await db.$client.close();
  });

  it("leaves an existing user alone and fills in the rest", async () => {
    const now = new Date();
    await db.insert(user).values({
      id: "existing-user",
      name: "Someone Else",
      email: demoData.owner.email,
      emailVerified: false,
      createdAt: now,
      updatedAt: now,
    });

    const result = await seedDemoData(db, { hashPassword });

    expect(result.owner).toEqual({ id: "existing-user", created: false });
    expect(result.member.created).toBe(true);
    expect(result.ownerMembership.created).toBe(true);

    const [existing] = await db
      .select({ name: user.name, emailVerified: user.emailVerified })
      .from(user)
      .where(eq(user.id, "existing-user"));
    expect(existing).toEqual({ name: "Someone Else", emailVerified: false });

    // No password is added to an account the seed did not create.
    const accounts = await db
      .select()
      .from(account)
      .where(eq(account.userId, "existing-user"));
    expect(accounts).toEqual([]);
  });
});

describe("checkSeedTarget", () => {
  const local = "postgres://postgres:postgres@localhost:5432/gatehouse";

  it.each([
    local,
    "postgresql://postgres:postgres@127.0.0.1:5432/gatehouse",
    "postgres://postgres:postgres@[::1]:5432/gatehouse",
  ])("allows the local database %s", (databaseUrl) => {
    expect(
      checkSeedTarget({ databaseUrl, nodeEnv: "development" }),
    ).toBeUndefined();
  });

  it("allows the URL from .env.example", async () => {
    const { readFile } = await import("node:fs/promises");
    const example = await readFile(".env.example", "utf8");
    const databaseUrl = example.match(/^DATABASE_URL=(.*)$/m)?.[1];
    expect(databaseUrl).toBeTruthy();
    expect(
      checkSeedTarget({ databaseUrl, nodeEnv: undefined }),
    ).toBeUndefined();
  });

  it("refuses when NODE_ENV is production, even with --allow-remote", () => {
    expect(
      checkSeedTarget({ databaseUrl: local, nodeEnv: "production" }),
    ).toMatch(/production/);
    expect(
      checkSeedTarget({
        databaseUrl: local,
        nodeEnv: "production",
        allowRemote: true,
      }),
    ).toMatch(/production/);
  });

  it("refuses a remote database unless --allow-remote is passed", () => {
    const databaseUrl =
      "postgres://user:secret@ep-cool-name.us-east-2.aws.neon.tech/neondb";
    const refusal = checkSeedTarget({ databaseUrl, nodeEnv: "development" });
    expect(refusal).toMatch(/not a local database/);
    expect(refusal).not.toContain("secret");
    expect(
      checkSeedTarget({
        databaseUrl,
        nodeEnv: "development",
        allowRemote: true,
      }),
    ).toBeUndefined();
  });

  it.each([
    [undefined, /not set/],
    ["  ", /not set/],
    ["not a url", /not a valid URL/],
    ["mysql://root@localhost/gatehouse", /postgres:\/\//],
  ])("refuses DATABASE_URL %j", (databaseUrl, message) => {
    expect(checkSeedTarget({ databaseUrl, nodeEnv: "development" })).toMatch(
      message,
    );
  });
});

describe("formatSeedResult", () => {
  it("says what was created and what was already there", () => {
    const text = formatSeedResult({
      owner: { id: "a", created: true },
      member: { id: "b", created: false },
      organization: { id: "c", created: true },
      ownerMembership: { id: "d", created: true },
      memberMembership: { id: "e", created: false },
    });
    expect(text).toContain(`User ${demoData.owner.email} (owner): created`);
    expect(text).toContain(
      `User ${demoData.member.email} (member): already there`,
    );
    expect(text).toContain(demoData.password);
  });
});
