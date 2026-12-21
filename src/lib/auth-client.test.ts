import { afterEach, describe, expect, it, vi } from "vitest";

async function loadClient() {
  vi.resetModules();
  return import("./auth-client");
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("authClient", () => {
  it("exposes the session hook and sign-in/sign-out actions", async () => {
    const { authClient } = await loadClient();

    expect(typeof authClient.useSession).toBe("function");
    expect(typeof authClient.getSession).toBe("function");
    expect(typeof authClient.signIn).toBe("function");
    expect(typeof authClient.signOut).toBe("function");
  });

  it("calls /api/auth on the page's own origin, sending cookies", async () => {
    // Simulate the browser: no env vars, just the page's location.
    vi.stubEnv("BETTER_AUTH_URL", "");
    vi.stubGlobal("window", {
      location: { origin: "https://app.example.test" },
    });
    const fetchMock = vi.fn<typeof fetch>(
      async () =>
        new Response("null", {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { authClient } = await loadClient();

    const { data } = await authClient.getSession();

    expect(data).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [input, init] = fetchMock.mock.calls[0];
    expect(String(input)).toBe("https://app.example.test/api/auth/get-session");
    expect(init?.credentials).toBe("include");
  });
});
