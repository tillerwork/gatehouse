import { describe, expect, it } from "vitest";
import {
  SIGN_IN_PATH,
  decideRoute,
  isAddingAccount,
  isProtectedPath,
  isSignedOutOnlyPath,
  signInRedirect,
} from "./route-protection";

function signedOut(pathname: string, search = "") {
  return decideRoute({ pathname, search, hasSessionCookie: false });
}

function signedIn(pathname: string, search = "") {
  return decideRoute({ pathname, search, hasSessionCookie: true });
}

describe("isProtectedPath", () => {
  it("covers /dashboard, /settings, /invitations, /admin and /device and their subpaths", () => {
    expect(isProtectedPath("/device")).toBe(true);
    expect(isProtectedPath("/device/")).toBe(true);
    expect(isProtectedPath("/admin")).toBe(true);
    expect(isProtectedPath("/admin/users")).toBe(true);
    expect(isProtectedPath("/invitations/abc123")).toBe(true);
    expect(isProtectedPath("/invitations")).toBe(true);
    expect(isProtectedPath("/dashboard")).toBe(true);
    expect(isProtectedPath("/dashboard/")).toBe(true);
    expect(isProtectedPath("/dashboard/projects/1")).toBe(true);
    expect(isProtectedPath("/settings")).toBe(true);
    expect(isProtectedPath("/settings/security")).toBe(true);
  });

  it("does not cover look-alike or public paths", () => {
    expect(isProtectedPath("/dashboards")).toBe(false);
    expect(isProtectedPath("/settings-help")).toBe(false);
    expect(isProtectedPath("/invitationsx")).toBe(false);
    expect(isProtectedPath("/administrator")).toBe(false);
    expect(isProtectedPath("/devices")).toBe(false);
    expect(isProtectedPath("/")).toBe(false);
    expect(isProtectedPath("/sign-in")).toBe(false);
    expect(isProtectedPath("/blog/dashboard")).toBe(false);
  });
});

describe("isSignedOutOnlyPath", () => {
  it("covers the sign-in, sign-up and two-factor pages", () => {
    expect(isSignedOutOnlyPath("/sign-in")).toBe(true);
    expect(isSignedOutOnlyPath("/sign-in/")).toBe(true);
    expect(isSignedOutOnlyPath("/sign-up")).toBe(true);
    expect(isSignedOutOnlyPath("/two-factor")).toBe(true);
    expect(isSignedOutOnlyPath("/two-factor/")).toBe(true);
  });

  it("leaves the other auth pages alone", () => {
    expect(isSignedOutOnlyPath("/forgot-password")).toBe(false);
    expect(isSignedOutOnlyPath("/reset-password")).toBe(false);
    expect(isSignedOutOnlyPath("/verify-email")).toBe(false);
    expect(isSignedOutOnlyPath("/sign-in-help")).toBe(false);
    expect(isSignedOutOnlyPath("/")).toBe(false);
  });
});

describe("signInRedirect", () => {
  it("carries the original path and query as callbackURL", () => {
    const location = signInRedirect("/settings/security?tab=2fa&x=1");
    const url = new URL(location, "http://localhost");
    expect(url.pathname).toBe(SIGN_IN_PATH);
    expect(url.searchParams.get("callbackURL")).toBe(
      "/settings/security?tab=2fa&x=1",
    );
  });

  it("drops a callbackURL that is not a safe relative path", () => {
    expect(signInRedirect("//evil.example")).toBe(SIGN_IN_PATH);
    expect(signInRedirect("https://evil.example/x")).toBe(SIGN_IN_PATH);
    expect(signInRedirect("/\\evil.example")).toBe(SIGN_IN_PATH);
  });
});

describe("decideRoute: signed out", () => {
  it("redirects protected routes to sign-in with a callbackURL", () => {
    expect(signedOut("/dashboard")).toEqual({
      action: "redirect",
      location: "/sign-in?callbackURL=%2Fdashboard",
    });
    expect(signedOut("/settings/security", "?tab=2fa")).toEqual({
      action: "redirect",
      location: "/sign-in?callbackURL=%2Fsettings%2Fsecurity%3Ftab%3D2fa",
    });
  });

  it("lets public and auth pages through", () => {
    for (const path of ["/", "/sign-in", "/sign-up", "/forgot-password"]) {
      expect(signedOut(path)).toEqual({ action: "next" });
    }
  });
});

describe("decideRoute: signed in", () => {
  it("sends sign-in and sign-up to the dashboard", () => {
    expect(signedIn("/sign-in")).toEqual({
      action: "redirect",
      location: "/dashboard",
    });
    expect(signedIn("/sign-up")).toEqual({
      action: "redirect",
      location: "/dashboard",
    });
  });

  it("honors a relative callbackURL", () => {
    expect(
      signedIn("/sign-in", "?callbackURL=%2Fsettings%3Ftab%3Dsecurity"),
    ).toEqual({ action: "redirect", location: "/settings?tab=security" });
  });

  it("lets protected and public pages through", () => {
    for (const path of ["/dashboard", "/settings/security", "/"]) {
      expect(signedIn(path)).toEqual({ action: "next" });
    }
  });
});

describe("decideRoute: open-redirect guard", () => {
  const attacks = [
    "https://evil.example",
    "http://evil.example/dashboard",
    "//evil.example",
    "//evil.example/%2F..",
    "/\\evil.example",
    "\\\\evil.example",
    "javascript:alert(1)",
    "data:text/html,hi",
    "dashboard",
    "/\tevil.example",
    "%2F%2Fevil.example",
  ];

  for (const callbackURL of attacks) {
    it(`falls back to /dashboard for ${JSON.stringify(callbackURL)}`, () => {
      const search = `?${new URLSearchParams({ callbackURL })}`;
      expect(signedIn("/sign-in", search)).toEqual({
        action: "redirect",
        location: "/dashboard",
      });
      expect(signedIn("/sign-up", search)).toEqual({
        action: "redirect",
        location: "/dashboard",
      });
    });
  }

  it("never redirects off-site, whatever the callbackURL", () => {
    for (const callbackURL of attacks) {
      const decision = signedIn(
        "/sign-in",
        `?${new URLSearchParams({ callbackURL })}`,
      );
      if (decision.action !== "redirect") throw new Error("expected redirect");
      const target = new URL(decision.location, "https://gatehouse.test");
      expect(target.origin).toBe("https://gatehouse.test");
    }
  });
});

describe("decideRoute: adding another account", () => {
  it.each(["/sign-in", "/two-factor", "/sign-in/"])(
    "lets a signed-in user open %s with addAccount=1",
    (pathname) => {
      expect(
        decideRoute({
          pathname,
          search: "?addAccount=1&callbackURL=%2Fsettings",
          hasSessionCookie: true,
        }),
      ).toEqual({ action: "next" });
    },
  );

  it("still sends a signed-in user away from sign-up", () => {
    expect(
      decideRoute({
        pathname: "/sign-up",
        search: "?addAccount=1",
        hasSessionCookie: true,
      }),
    ).toEqual({ action: "redirect", location: "/dashboard" });
  });

  it.each(["?addAccount=0", "?addAccount=yes", ""])(
    "sends a signed-in user from /sign-in%s to the dashboard",
    (search) => {
      expect(
        decideRoute({ pathname: "/sign-in", search, hasSessionCookie: true }),
      ).toEqual({ action: "redirect", location: "/dashboard" });
    },
  );

  it("changes nothing for signed-out visitors", () => {
    expect(
      decideRoute({
        pathname: "/sign-in",
        search: "?addAccount=1",
        hasSessionCookie: false,
      }),
    ).toEqual({ action: "next" });
    expect(isAddingAccount("/dashboard", "?addAccount=1")).toBe(false);
  });
});
