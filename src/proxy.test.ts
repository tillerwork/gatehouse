import {
  getRedirectUrl,
  unstable_doesMiddlewareMatch,
} from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { COOKIE_PREFIX, SESSION_COOKIE_NAME } from "@/lib/session-policy";
import { config, proxy } from "./proxy";

const ORIGIN = "https://gatehouse.test";
const SESSION_COOKIE = SESSION_COOKIE_NAME;

function request(path: string, cookies: Record<string, string> = {}) {
  const headers = new Headers();
  const cookie = Object.entries(cookies)
    .map(([name, value]) => `${name}=${value}`)
    .join("; ");
  if (cookie) headers.set("cookie", cookie);
  return new NextRequest(new URL(path, ORIGIN), { headers });
}

function run(path: string, cookies?: Record<string, string>) {
  const response = proxy(request(path, cookies));
  return { response, location: getRedirectUrl(response) };
}

describe("proxy matcher", () => {
  it.each([
    "/dashboard",
    "/dashboard/projects/1",
    "/settings",
    "/settings/security",
    "/invitations/abc123",
    "/admin",
    "/admin/users",
    "/device",
    "/sign-in",
    "/sign-up",
    "/two-factor",
  ])("runs on %s", (url) => {
    expect(unstable_doesMiddlewareMatch({ config, url })).toBe(true);
  });

  it.each([
    "/",
    "/api/auth/get-session",
    "/forgot-password",
    "/dashboards",
    "/devices",
    "/_next/static/chunk.js",
  ])("skips %s", (url) => {
    expect(unstable_doesMiddlewareMatch({ config, url })).toBe(false);
  });
});

describe("proxy without a session cookie", () => {
  it("redirects /dashboard to sign-in with the path as callbackURL", () => {
    const { response, location } = run("/dashboard");
    expect(response.status).toBe(307);
    expect(location).toBe(`${ORIGIN}/sign-in?callbackURL=%2Fdashboard`);
  });

  it("sends an invitation link to sign-in and back to the invitation", () => {
    const { location } = run("/invitations/inv-123");
    const url = new URL(location!);
    expect(url.pathname).toBe("/sign-in");
    expect(url.searchParams.get("callbackURL")).toBe("/invitations/inv-123");
  });

  it("sends /device to sign-in and back with the code filled in", () => {
    const { location } = run("/device?user_code=ABCDEFGH");
    const url = new URL(location!);
    expect(url.pathname).toBe("/sign-in");
    expect(url.searchParams.get("callbackURL")).toBe(
      "/device?user_code=ABCDEFGH",
    );
  });

  it("sends /admin to sign-in and back to the admin area", () => {
    const { location } = run("/admin?q=ada");
    const url = new URL(location!);
    expect(url.pathname).toBe("/sign-in");
    expect(url.searchParams.get("callbackURL")).toBe("/admin?q=ada");
  });

  it("keeps the nested path and query in callbackURL", () => {
    const { location } = run("/settings/security?tab=2fa");
    const url = new URL(location!);
    expect(url.origin).toBe(ORIGIN);
    expect(url.pathname).toBe("/sign-in");
    expect(url.searchParams.get("callbackURL")).toBe(
      "/settings/security?tab=2fa",
    );
  });

  it("is not fooled by unrelated or look-alike cookies", () => {
    const lookAlikes: Record<string, string>[] = [
      { "other.session_token": "x" },
      { session_token: "x" },
      { [`${COOKIE_PREFIX}.session_data`]: "x" },
      // Better Auth's default name: the app sets its own prefix.
      { "better-auth.session_token": "x" },
      { [SESSION_COOKIE]: "" },
    ];
    for (const cookies of lookAlikes) {
      expect(run("/dashboard", cookies).location).toBe(
        `${ORIGIN}/sign-in?callbackURL=%2Fdashboard`,
      );
    }
  });

  it("lets sign-in, sign-up and the two-factor step render", () => {
    expect(run("/sign-in").location).toBeNull();
    expect(run("/sign-up").location).toBeNull();
    expect(run("/two-factor?callbackURL=%2Fsettings").location).toBeNull();
  });
});

describe("proxy with a session cookie", () => {
  const signedIn = { [SESSION_COOKIE]: "token.signature" };

  it("lets protected pages through", () => {
    expect(run("/dashboard", signedIn).location).toBeNull();
    expect(run("/settings/security", signedIn).location).toBeNull();
  });

  it("accepts the __Secure- cookie used over HTTPS", () => {
    const secure = { [`__Secure-${SESSION_COOKIE}`]: "token.signature" };
    expect(run("/dashboard", secure).location).toBeNull();
    expect(run("/sign-in", secure).location).toBe(`${ORIGIN}/dashboard`);
  });

  it("sends sign-in and sign-up to the dashboard", () => {
    expect(run("/sign-in", signedIn).location).toBe(`${ORIGIN}/dashboard`);
    expect(run("/sign-up", signedIn).location).toBe(`${ORIGIN}/dashboard`);
  });

  it("sends the two-factor step on to its callbackURL", () => {
    expect(run("/two-factor", signedIn).location).toBe(`${ORIGIN}/dashboard`);
    expect(run("/two-factor?callbackURL=%2Fsettings", signedIn).location).toBe(
      `${ORIGIN}/settings`,
    );
    expect(
      run("/two-factor?callbackURL=https%3A%2F%2Fevil.example", signedIn)
        .location,
    ).toBe(`${ORIGIN}/dashboard`);
  });

  it("follows a relative callbackURL", () => {
    expect(
      run("/sign-in?callbackURL=%2Fsettings%3Ftab%3D2fa", signedIn).location,
    ).toBe(`${ORIGIN}/settings?tab=2fa`);
  });

  it.each([
    "https://evil.example",
    "//evil.example",
    "/\\evil.example",
    "javascript:alert(1)",
  ])("ignores an off-site callbackURL %s", (callbackURL) => {
    const search = new URLSearchParams({ callbackURL });
    const { location } = run(`/sign-in?${search}`, signedIn);
    expect(location).toBe(`${ORIGIN}/dashboard`);
    expect(new URL(location!).origin).toBe(ORIGIN);
  });
});
