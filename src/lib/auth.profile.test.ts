import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { user } from "@/lib/db/schema";
import { createTestDb, type TestDb } from "@/lib/db/test-utils";
import {
  INVALID_AVATAR_URL,
  INVALID_PROFILE_NAME,
  PROFILE_NAME_MAX_LENGTH,
} from "@/lib/profile";
import { SESSION_COOKIE_NAME } from "@/lib/session-policy";
import { avatarUrl } from "@/lib/user-display";
import { newClientIpHeaders } from "@/lib/test-client-ip";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

/**
 * Proves the profile rules on the server, through real HTTP requests to
 * Better Auth's `/update-user` on a PGlite database: valid names and avatar
 * URLs are saved, and empty or overlong names and non-https avatar URLs are
 * refused with nothing saved, whoever sends the request.
 */

const BASE_URL = "http://localhost:3000";
vi.stubEnv("BETTER_AUTH_URL", BASE_URL);
vi.stubEnv("BETTER_AUTH_SECRET", "profile-test-secret-".padEnd(48, "x"));
vi.stubEnv("DATABASE_URL", "postgres://app:pw@db.example.test:5432/app");

const { createAuth } = await import("./auth");
const { createTestSession } = await import("@/lib/auth-test-utils");

let db: TestDb;
let auth: ReturnType<typeof createAuth>;

beforeAll(async () => {
  db = await createTestDb();
  auth = createAuth(db);
});

afterAll(async () => {
  await db.$client.close();
  vi.unstubAllEnvs();
});

const ORIGINAL = {
  name: "Ada Lovelace",
  image: "https://avatars.example.test/ada.png",
};

/** A signed-in user with a name and avatar, and their session cookie. */
async function signedInUser() {
  const login = await createTestSession(db, {
    email: `profile-${crypto.randomUUID()}@example.test`,
    ...ORIGINAL,
  });
  return { id: login.user.id, cookie: login.headers.get("cookie") ?? "" };
}

/** POSTs to `/update-user` from the app's origin, as the browser client does. */
async function updateUser(body: unknown, cookie?: string) {
  const response = await auth.handler(
    new Request(`${BASE_URL}/api/auth/update-user`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: BASE_URL,
        ...newClientIpHeaders(),
        ...(cookie ? { cookie } : {}),
      },
      body: JSON.stringify(body),
    }),
  );
  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown> | null,
  };
}

async function profileOf(id: string) {
  const [row] = await db
    .select({ name: user.name, image: user.image })
    .from(user)
    .where(eq(user.id, id));
  return row;
}

describe("saving a valid profile", () => {
  it("persists the new name and avatar", async () => {
    const ada = await signedInUser();

    const result = await updateUser(
      {
        name: "Ada King",
        image: "https://images.example.test/ada-king.jpg",
      },
      ada.cookie,
    );

    expect(result.status).toBe(200);
    expect(await profileOf(ada.id)).toEqual({
      name: "Ada King",
      image: "https://images.example.test/ada-king.jpg",
    });
  });

  it("saves the name trimmed", async () => {
    const ada = await signedInUser();

    await updateUser({ name: "   Ada King  " }, ada.cookie);

    expect((await profileOf(ada.id)).name).toBe("Ada King");
  });

  it(`accepts a name of exactly ${PROFILE_NAME_MAX_LENGTH} characters`, async () => {
    const ada = await signedInUser();
    const name = "a".repeat(PROFILE_NAME_MAX_LENGTH);

    const result = await updateUser({ name }, ada.cookie);

    expect(result.status).toBe(200);
    expect((await profileOf(ada.id)).name).toBe(name);
  });

  it("removes the avatar when it is sent as null", async () => {
    const ada = await signedInUser();

    const result = await updateUser({ image: null }, ada.cookie);

    expect(result.status).toBe(200);
    expect((await profileOf(ada.id)).image).toBeNull();
  });

  it("treats an empty avatar URL as no avatar", async () => {
    const ada = await signedInUser();

    const result = await updateUser({ image: "   " }, ada.cookie);

    expect(result.status).toBe(200);
    const saved = await profileOf(ada.id);
    expect(avatarUrl({ email: "ada@example.test", ...saved })).toBeNull();
  });

  it("changes only the fields that are sent", async () => {
    const ada = await signedInUser();

    await updateUser({ name: "Countess Lovelace" }, ada.cookie);

    expect(await profileOf(ada.id)).toEqual({
      name: "Countess Lovelace",
      image: ORIGINAL.image,
    });
  });

  it("shows the new values in the session right away", async () => {
    const ada = await signedInUser();
    await updateUser(
      { name: "Ada King", image: "https://images.example.test/new.png" },
      ada.cookie,
    );

    const response = await auth.handler(
      new Request(`${BASE_URL}/api/auth/get-session`, {
        headers: { cookie: ada.cookie, ...newClientIpHeaders() },
      }),
    );
    const session = (await response.json()) as {
      user: { name: string; image: string };
    };

    expect(session.user).toMatchObject({
      name: "Ada King",
      image: "https://images.example.test/new.png",
    });
  });
});

describe("refusing a bad profile", () => {
  it.each([
    ["an empty name", ""],
    ["a name of only spaces", "    "],
    [
      `a name over ${PROFILE_NAME_MAX_LENGTH} characters`,
      "a".repeat(PROFILE_NAME_MAX_LENGTH + 1),
    ],
    ["a name that is not text", 42],
  ])("refuses %s and saves nothing", async (_, name) => {
    const ada = await signedInUser();

    const result = await updateUser(
      { name, image: "https://images.example.test/other.png" },
      ada.cookie,
    );

    expect(result.status).toBe(400);
    expect(result.body).toMatchObject({ code: INVALID_PROFILE_NAME });
    expect(await profileOf(ada.id)).toEqual(ORIGINAL);
  });

  it.each([
    ["plain http", "http://images.example.test/ada.png"],
    ["javascript:", "javascript:alert(1)"],
    ["a data: URL", "data:image/png;base64,iVBORw0KGgo="],
    ["a relative path", "/images/ada.png"],
    ["a URL with a password", "https://user:pw@images.example.test/a.png"],
    ["an overlong URL", `https://example.test/${"a".repeat(2100)}`],
    ["a value that is not text", { url: "https://example.test/a.png" }],
  ])("refuses %s as the avatar and saves nothing", async (_, image) => {
    const ada = await signedInUser();

    const result = await updateUser({ name: "Ada King", image }, ada.cookie);

    expect(result.status).toBe(400);
    expect(result.body).toMatchObject({ code: INVALID_AVATAR_URL });
    expect(await profileOf(ada.id)).toEqual(ORIGINAL);
  });

  it("refuses a signed-out request", async () => {
    const ada = await signedInUser();

    const result = await updateUser({ name: "Mallory" });

    expect(result.status).toBe(401);
    expect(await profileOf(ada.id)).toEqual(ORIGINAL);
  });

  it("refuses a forged session cookie", async () => {
    const result = await updateUser(
      { name: "Mallory" },
      `${SESSION_COOKIE_NAME}=made-up.forged-signature`,
    );

    expect(result.status).toBe(401);
  });

  it("still refuses an email change through this endpoint", async () => {
    const ada = await signedInUser();

    const result = await updateUser(
      { name: "Ada King", email: "mallory@example.test" },
      ada.cookie,
    );

    expect(result.status).toBe(400);
    expect((await profileOf(ada.id)).name).toBe(ORIGINAL.name);
  });
});
