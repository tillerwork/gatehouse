import { eq } from "drizzle-orm";
import {
  createLocalJWKSet,
  decodeJwt,
  decodeProtectedHeader,
  exportJWK,
  generateKeyPair,
  jwtVerify,
  SignJWT,
  type JSONWebKeySet,
} from "jose";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  ACCESS_TOKEN_ALGORITHM,
  ACCESS_TOKEN_PATH,
  ACCESS_TOKEN_TTL_SECONDS,
  JWKS_PATH,
} from "@/lib/access-tokens";
import { authHttp } from "@/lib/auth-http-test-utils";
import { jwks as jwksTable, user as userTable } from "@/lib/db/schema";
import type { TestDb } from "@/lib/db/test-utils";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

const testDb = vi.hoisted(() => ({ current: undefined as TestDb | undefined }));

// Back the app's `auth` instance with a PGlite database instead of
// DATABASE_URL.
vi.mock("@/lib/db", async () => {
  const { createTestDb } = await import("@/lib/db/test-utils");
  testDb.current = await createTestDb();
  return { db: testDb.current };
});

const BASE_URL = "http://localhost:3000";
vi.stubEnv("BETTER_AUTH_URL", BASE_URL);
vi.stubEnv("BETTER_AUTH_SECRET", "jwt-test-secret-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { auth } = await import("./auth");
const { jwtPluginOptions } = await import("./jwt-plugin");
const { verifyAccessToken } = await import("./access-token-session");
const { GET: getJwtMe } = await import("@/app/api/jwt/me/route");
const { createTestSession } = await import("./auth-test-utils");

const http = authHttp(() => auth, BASE_URL);

function database(): TestDb {
  if (!testDb.current) throw new Error("test database was not created");
  return testDb.current;
}

/** A new signed-in user and the cookie their browser would send. */
async function signedInUser() {
  const login = await createTestSession(database(), {
    name: "Token Owner",
    email: `jwt-${crypto.randomUUID()}@example.test`,
  });
  return { ...login, cookie: login.headers.get("cookie") ?? "" };
}

/** Asks `/token` for a token the way `authClient.token()` does. */
async function tokenFor(cookie: string): Promise<string> {
  const response = await http.get(ACCESS_TOKEN_PATH, { cookie });
  expect(response.status).toBe(200);
  const { token } = (await response.json()) as { token: string };
  return token;
}

async function publicKeys(): Promise<JSONWebKeySet> {
  const response = await http.get(JWKS_PATH);
  expect(response.status).toBe(200);
  return (await response.json()) as JSONWebKeySet;
}

/** Verifies a token the way another service would, from the JWKS alone. */
async function verifyLikeAnotherService(token: string) {
  return jwtVerify(token, createLocalJWKSet(await publicKeys()), {
    issuer: BASE_URL,
    audience: BASE_URL,
    algorithms: [ACCESS_TOKEN_ALGORITHM],
  });
}

/** Signs a token with the app's key, with any claims the test wants. */
async function signWithAppKey(payload: Record<string, unknown>) {
  const { token } = await auth.api.signJWT({ body: { payload } });
  return token;
}

/** Calls `GET /api/jwt/me` with these headers. */
function callMe(headers: HeadersInit = {}) {
  return getJwtMe(new Request(`${BASE_URL}/api/jwt/me`, { headers }));
}

function bearer(token: string): HeadersInit {
  return { authorization: `Bearer ${token}` };
}

/** Swaps the payload of a token for another one, keeping the signature. */
function withChangedPayload(token: string, change: Record<string, unknown>) {
  const [header, , signature] = token.split(".");
  const payload = { ...decodeJwt(token), ...change };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${encoded}.${signature}`;
}

beforeEach(() => {
  vi.useRealTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await testDb.current?.$client.close();
  vi.unstubAllEnvs();
});

describe("JWT config", () => {
  it("pins Ed25519 keys, encrypted private keys and the app's issuer and audience", async () => {
    const { options } = await auth.$context;

    expect(options.plugins?.map(({ id }) => id)).toContain("jwt");
    expect(jwtPluginOptions({ baseURL: `${BASE_URL}/` })).toMatchObject({
      jwks: {
        keyPairConfig: { alg: "EdDSA", crv: "Ed25519" },
        disablePrivateKeyEncryption: false,
        jwksPath: JWKS_PATH,
      },
      jwt: {
        issuer: BASE_URL,
        audience: BASE_URL,
        expirationTime: `${ACCESS_TOKEN_TTL_SECONDS}s`,
      },
      disableSettingJwtHeader: true,
    });
  });
});

describe("getting a token", () => {
  it("gives a signed-in user a short-lived token that verifies against the JWKS", async () => {
    const owner = await signedInUser();

    const token = await tokenFor(owner.cookie);
    const { payload, protectedHeader } = await verifyLikeAnotherService(token);

    expect(protectedHeader.alg).toBe(ACCESS_TOKEN_ALGORITHM);
    expect(protectedHeader.kid).toEqual(expect.any(String));
    expect(payload.sub).toBe(owner.user.id);
    expect(payload.iss).toBe(BASE_URL);
    expect(payload.aud).toBe(BASE_URL);
    expect(payload.exp! - payload.iat!).toBe(ACCESS_TOKEN_TTL_SECONDS);
  });

  it("carries only the user's id, name and email", async () => {
    const owner = await signedInUser();

    const payload = decodeJwt(await tokenFor(owner.cookie));

    expect(payload).toMatchObject({
      sub: owner.user.id,
      name: "Token Owner",
      email: owner.user.email,
    });
    expect(Object.keys(payload).sort()).toEqual(
      ["aud", "email", "exp", "iat", "iss", "name", "sub"].sort(),
    );
  });

  it("refuses a signed-out request", async () => {
    const response = await http.get(ACCESS_TOKEN_PATH);

    expect(response.status).toBe(401);
    expect(await response.text()).not.toContain('token":"ey');
  });

  it("refuses a forged session cookie", async () => {
    const owner = await signedInUser();
    const [name] = owner.cookie.split("=");

    const response = await http.get(ACCESS_TOKEN_PATH, {
      cookie: `${name}=forged.value`,
    });

    expect(response.status).toBe(401);
  });

  it("does not add a token to every get-session answer", async () => {
    const owner = await signedInUser();

    const response = await http.get("/get-session", { cookie: owner.cookie });

    expect(response.status).toBe(200);
    expect(response.headers.get("set-auth-jwt")).toBeNull();
  });
});

describe("the JWKS", () => {
  it("serves only public keys", async () => {
    const owner = await signedInUser();
    await tokenFor(owner.cookie);

    const { keys } = await publicKeys();

    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      expect(key).toMatchObject({ kty: "OKP", crv: "Ed25519", alg: "EdDSA" });
      expect(key.kid).toEqual(expect.any(String));
      expect(key).not.toHaveProperty("d");
      expect(key).not.toHaveProperty("privateKey");
    }
  });

  it("is served without a session", async () => {
    const response = await http.get(JWKS_PATH);

    expect(response.status).toBe(200);
  });

  it("stores the private key encrypted", async () => {
    const owner = await signedInUser();
    await tokenFor(owner.cookie);

    const rows = await database().select().from(jwksTable);

    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.privateKey).not.toContain('"kty"');
      expect(row.privateKey).not.toContain('"d"');
      expect(JSON.parse(row.publicKey)).not.toHaveProperty("d");
    }
  });
});

describe("verifying a token", () => {
  it("accepts a fresh token", async () => {
    const owner = await signedInUser();

    const user = await verifyAccessToken(await tokenFor(owner.cookie));

    expect(user).toEqual({
      id: owner.user.id,
      name: "Token Owner",
      email: owner.user.email,
    });
  });

  it("still accepts a token just before it expires", async () => {
    const owner = await signedInUser();
    const token = await tokenFor(owner.cookie);
    const { exp } = decodeJwt(token);

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime((exp! - 5) * 1000);

    expect(await verifyAccessToken(token)).not.toBeNull();
  });

  it("refuses an expired token", async () => {
    const owner = await signedInUser();
    const token = await tokenFor(owner.cookie);
    const { exp } = decodeJwt(token);

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime((exp! + 1) * 1000);

    expect(await verifyAccessToken(token)).toBeNull();
    await expect(verifyLikeAnotherService(token)).rejects.toThrow();
  });

  it("refuses a token whose payload was changed", async () => {
    const owner = await signedInUser();
    const other = await signedInUser();
    const token = await tokenFor(owner.cookie);

    const forged = withChangedPayload(token, { sub: other.user.id });

    expect(await verifyAccessToken(forged)).toBeNull();
    await expect(verifyLikeAnotherService(forged)).rejects.toThrow();
  });

  it("refuses a token signed by another key, even with the app's key id", async () => {
    const owner = await signedInUser();
    const { kid } = decodeProtectedHeader(await tokenFor(owner.cookie));
    const { privateKey } = await generateKeyPair("EdDSA", { crv: "Ed25519" });
    const claims = { sub: owner.user.id, name: "x", email: owner.user.email };

    const sameKid = await new SignJWT(claims)
      .setProtectedHeader({ alg: "EdDSA", kid })
      .setIssuer(BASE_URL)
      .setAudience(BASE_URL)
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(privateKey);
    const unknownKid = await new SignJWT(claims)
      .setProtectedHeader({ alg: "EdDSA", kid: "not-a-real-key" })
      .setIssuer(BASE_URL)
      .setAudience(BASE_URL)
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(privateKey);

    expect(await verifyAccessToken(sameKid)).toBeNull();
    expect(await verifyAccessToken(unknownKid)).toBeNull();
    await expect(verifyLikeAnotherService(sameKid)).rejects.toThrow();
  });

  it("refuses an unsigned token", async () => {
    const owner = await signedInUser();
    const token = await tokenFor(owner.cookie);
    const header = Buffer.from(
      JSON.stringify({ alg: "none", kid: decodeProtectedHeader(token).kid }),
    ).toString("base64url");
    const [, payload] = token.split(".");

    expect(await verifyAccessToken(`${header}.${payload}.`)).toBeNull();
  });

  it("refuses a token with the wrong issuer", async () => {
    const owner = await signedInUser();

    const token = await signWithAppKey({
      sub: owner.user.id,
      iss: "https://other-app.example.test",
    });

    expect(await verifyAccessToken(token)).toBeNull();
  });

  it("refuses a token with the wrong audience", async () => {
    const owner = await signedInUser();

    const token = await signWithAppKey({
      sub: owner.user.id,
      aud: "https://other-app.example.test",
    });

    expect(await verifyAccessToken(token)).toBeNull();
  });

  it("refuses a token without an expiry", async () => {
    const owner = await signedInUser();
    const { privateKey, publicKey } = await generateKeyPair("EdDSA", {
      crv: "Ed25519",
    });
    // A key of the test's own, saved like the plugin saves one, so only
    // the missing expiry is wrong.
    const kid = `test-${crypto.randomUUID()}`;
    await database()
      .insert(jwksTable)
      .values({
        id: kid,
        publicKey: JSON.stringify(await exportJWK(publicKey)),
        privateKey: "unused",
        createdAt: new Date(),
        alg: "EdDSA",
        crv: "Ed25519",
      });
    const token = await new SignJWT({ sub: owner.user.id })
      .setProtectedHeader({ alg: "EdDSA", kid })
      .setIssuer(BASE_URL)
      .setAudience(BASE_URL)
      .setIssuedAt()
      .sign(privateKey);

    try {
      expect(await verifyAccessToken(token)).toBeNull();
    } finally {
      await database().delete(jwksTable).where(eq(jwksTable.id, kid));
    }
  });

  it.each(["", "not-a-jwt", "a.b.c", "x".repeat(10_000)])(
    "refuses a malformed token (%#)",
    async (token) => {
      expect(await verifyAccessToken(token)).toBeNull();
    },
  );

  it("refuses the token of a banned user", async () => {
    const owner = await signedInUser();
    const token = await tokenFor(owner.cookie);

    await database()
      .update(userTable)
      .set({ banned: true })
      .where(eq(userTable.id, owner.user.id));

    expect(await verifyAccessToken(token)).toBeNull();
  });

  it("refuses the token of a deleted user", async () => {
    const owner = await signedInUser();
    const token = await tokenFor(owner.cookie);

    await database().delete(userTable).where(eq(userTable.id, owner.user.id));

    expect(await verifyAccessToken(token)).toBeNull();
  });
});

describe("a token is not a session", () => {
  it("does not sign in to the auth API", async () => {
    const owner = await signedInUser();
    const token = await tokenFor(owner.cookie);

    const session = await http.get("/get-session", { headers: bearer(token) });
    const newToken = await http.get(ACCESS_TOKEN_PATH, {
      headers: bearer(token),
    });

    expect(await session.json()).toBeNull();
    expect(newToken.status).toBe(401);
  });
});

describe("GET /api/jwt/me", () => {
  it("answers with the token's user", async () => {
    const owner = await signedInUser();

    const response = await callMe(bearer(await tokenFor(owner.cookie)));

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      id: owner.user.id,
      name: "Token Owner",
      email: owner.user.email,
    });
  });

  it("accepts the scheme in any case", async () => {
    const owner = await signedInUser();
    const token = await tokenFor(owner.cookie);

    const response = await callMe({ authorization: `bearer ${token}` });

    expect(response.status).toBe(200);
  });

  it.each([
    ["no header", {}],
    ["an empty bearer", { authorization: "Bearer " }],
    ["another scheme", { authorization: "Basic dXNlcjpwYXNz" }],
    ["a made-up token", { authorization: "Bearer not.a.token" }],
  ])("answers 401 for %s", async (_, headers) => {
    const response = await callMe(headers);

    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain("Bearer");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("answers 401 for a session cookie alone", async () => {
    const owner = await signedInUser();

    const response = await callMe({ cookie: owner.cookie });

    expect(response.status).toBe(401);
  });

  it("answers 401 for an expired token", async () => {
    const owner = await signedInUser();
    const token = await tokenFor(owner.cookie);

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + (ACCESS_TOKEN_TTL_SECONDS + 60) * 1000);

    expect((await callMe(bearer(token))).status).toBe(401);
  });

  it("answers 401 for a banned user's token", async () => {
    const owner = await signedInUser();
    const token = await tokenFor(owner.cookie);
    await database()
      .update(userTable)
      .set({ banned: true })
      .where(eq(userTable.id, owner.user.id));

    expect((await callMe(bearer(token))).status).toBe(401);
  });
});
