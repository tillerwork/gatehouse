import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { DEFAULT_APP_ROLE } from "@/lib/admin";
import { ORGANIZATION_CREATOR_ROLE } from "@/lib/organizations";
import * as schema from "./schema";
import { account, member, organization, user } from "./schema";

/**
 * Demo data for a local database, written by `pnpm db:seed`
 * (`scripts/db-seed.ts`). Nothing here imports `server-only` or reads the
 * environment, so tests run it against PGlite.
 *
 * The seed makes two email/password users whose addresses are already
 * verified, so they can sign in at once, and one organization: the first
 * user owns it and the second is a plain member. Both share the password
 * below. It is public on purpose: this data is for a local database only,
 * and `checkSeedTarget` refuses production and remote databases.
 */
export const DEMO_PASSWORD = "gatehouse-demo-password";

export const demoData = {
  password: DEMO_PASSWORD,
  owner: { name: "Demo Owner", email: "demo@example.com" },
  member: { name: "Demo Member", email: "member@example.com" },
  organization: { name: "Demo Organization", slug: "demo" },
} as const;

/** The member role the second demo user gets in the demo organization. */
export const DEMO_MEMBER_ROLE = "member";

/**
 * Any Drizzle Postgres database with the app schema: the `postgres` client in
 * the seed script, or a PGlite database from `createTestDb()` in tests.
 */
export type SeedDb = PgDatabase<PgQueryResultHKT, typeof schema>;

export type SeedDeps = {
  /**
   * Hashes the demo password. The script passes Better Auth's own hasher
   * (`hashPassword` from `better-auth/crypto`, scrypt), the one sign-in uses
   * to check it. Called at most once per run, and only when a user is made.
   */
  hashPassword: (password: string) => Promise<string>;
};

/** What one record of the seed is and whether this run made it. */
export type SeedRecord = { id: string; created: boolean };

export type SeedResult = {
  owner: SeedRecord;
  member: SeedRecord;
  organization: SeedRecord;
  ownerMembership: SeedRecord;
  memberMembership: SeedRecord;
};

type Tx = Parameters<Parameters<SeedDb["transaction"]>[0]>[0];

/**
 * Finds the user with `email`, or makes them: a verified user with the
 * default app role and a `credential` account holding the password hash,
 * the same rows Better Auth writes for an email/password sign-up. An
 * existing user is left exactly as it is (no password is added to it).
 */
async function ensureUser(
  tx: Tx,
  values: { name: string; email: string },
  passwordHash: () => Promise<string>,
): Promise<SeedRecord> {
  const now = new Date();
  const [inserted] = await tx
    .insert(user)
    .values({
      id: randomUUID(),
      name: values.name,
      email: values.email,
      emailVerified: true,
      role: DEFAULT_APP_ROLE,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing({ target: user.email })
    .returning({ id: user.id });

  if (!inserted) {
    const [existing] = await tx
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, values.email));
    return { id: existing.id, created: false };
  }

  await tx.insert(account).values({
    id: randomUUID(),
    // Better Auth stores the user id as the account id of a credential account.
    accountId: inserted.id,
    providerId: "credential",
    userId: inserted.id,
    password: await passwordHash(),
    createdAt: now,
    updatedAt: now,
  });
  return { id: inserted.id, created: true };
}

async function ensureOrganization(
  tx: Tx,
  values: { name: string; slug: string },
): Promise<SeedRecord> {
  const [inserted] = await tx
    .insert(organization)
    .values({
      id: randomUUID(),
      name: values.name,
      slug: values.slug,
      createdAt: new Date(),
    })
    .onConflictDoNothing({ target: organization.slug })
    .returning({ id: organization.id });
  if (inserted) return { id: inserted.id, created: true };

  const [existing] = await tx
    .select({ id: organization.id })
    .from(organization)
    .where(eq(organization.slug, values.slug));
  return { id: existing.id, created: false };
}

/** Adds the user to the organization with `role` unless they already belong to it. */
async function ensureMembership(
  tx: Tx,
  organizationId: string,
  userId: string,
  role: string,
): Promise<SeedRecord> {
  const [existing] = await tx
    .select({ id: member.id })
    .from(member)
    .where(
      and(eq(member.organizationId, organizationId), eq(member.userId, userId)),
    );
  if (existing) return { id: existing.id, created: false };

  const [inserted] = await tx
    .insert(member)
    .values({
      id: randomUUID(),
      organizationId,
      userId,
      role,
      createdAt: new Date(),
    })
    .returning({ id: member.id });
  return { id: inserted.id, created: true };
}

/**
 * Writes the demo users, organization and memberships in one transaction.
 * Safe to run any number of times: whatever already exists (matched by
 * email, slug, or organization and user) is kept as it is, and only what is
 * missing is added.
 */
export async function seedDemoData(
  db: SeedDb,
  deps: SeedDeps,
): Promise<SeedResult> {
  let hash: Promise<string> | undefined;
  const passwordHash = () => (hash ??= deps.hashPassword(demoData.password));

  return db.transaction(async (tx) => {
    const owner = await ensureUser(tx, demoData.owner, passwordHash);
    const demoMember = await ensureUser(tx, demoData.member, passwordHash);
    const org = await ensureOrganization(tx, demoData.organization);
    // Lock the organization row so two seeds running at once cannot both
    // add the same membership.
    await tx
      .select({ id: organization.id })
      .from(organization)
      .where(eq(organization.id, org.id))
      .for("update");
    const ownerMembership = await ensureMembership(
      tx,
      org.id,
      owner.id,
      ORGANIZATION_CREATOR_ROLE,
    );
    const memberMembership = await ensureMembership(
      tx,
      org.id,
      demoMember.id,
      DEMO_MEMBER_ROLE,
    );
    return {
      owner,
      member: demoMember,
      organization: org,
      ownerMembership,
      memberMembership,
    };
  });
}

/** Hosts the seed writes to without `--allow-remote`. */
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export type SeedTarget = {
  databaseUrl: string | undefined;
  nodeEnv: string | undefined;
  /** Set by `--allow-remote`: write to a database that is not on this machine. */
  allowRemote?: boolean;
};

/**
 * Why the seed must not write to this database, or `undefined` when it may.
 * The demo users have a published password, so the seed refuses whenever
 * NODE_ENV is "production" (no flag overrides that) and, unless
 * `allowRemote` is set, any database that is not on this machine.
 */
export function checkSeedTarget(target: SeedTarget): string | undefined {
  if (target.nodeEnv === "production") {
    return "Refusing to seed: NODE_ENV is production. The demo users have a public password.";
  }
  const raw = target.databaseUrl?.trim();
  if (!raw) {
    return "DATABASE_URL is not set. Copy .env.example to .env.local first.";
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return "DATABASE_URL is not a valid URL.";
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    return "DATABASE_URL must start with postgres:// or postgresql://.";
  }
  if (!LOCAL_HOSTS.has(url.hostname) && !target.allowRemote) {
    return `Refusing to seed ${url.hostname}: it is not a local database. The demo users have a public password; pass --allow-remote if you really mean it.`;
  }
  return undefined;
}

/** A short report of a seed run, one line per record, for the script to print. */
export function formatSeedResult(result: SeedResult): string {
  const state = (record: SeedRecord) =>
    record.created ? "created" : "already there";
  const { owner, member: demoMember, organization: org } = demoData;
  return [
    `User ${owner.email} (owner): ${state(result.owner)}`,
    `User ${demoMember.email} (member): ${state(result.member)}`,
    `Organization "${org.name}" (${org.slug}): ${state(result.organization)}`,
    `Membership ${owner.email} as ${ORGANIZATION_CREATOR_ROLE}: ${state(result.ownerMembership)}`,
    `Membership ${demoMember.email} as ${DEMO_MEMBER_ROLE}: ${state(result.memberMembership)}`,
    `Sign in with either email and the password "${demoData.password}".`,
  ].join("\n");
}
