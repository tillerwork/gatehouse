// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  oauthErrorMessage,
  SocialSignInButtons,
} from "./social-sign-in-buttons";

const navigation = vi.hoisted(() => ({ pathname: "/sign-in" }));
vi.mock("next/navigation", () => ({
  usePathname: () => navigation.pathname,
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

// The real client would call the network and leave the page; tests drive it.
const signInSocial = vi.fn();
// The cookie value `authClient.getLastUsedLoginMethod()` returns.
const lastUsed = vi.hoisted(() => ({ value: null as string | null }));
vi.mock("@/lib/auth-client", () => ({
  authClient: {
    signIn: { social: (...args: unknown[]) => signInSocial(...args) },
    getLastUsedLoginMethod: () => lastUsed.value,
  },
}));

beforeEach(() => {
  navigation.pathname = "/sign-in";
  window.history.replaceState({}, "", "/sign-in");
});

afterEach(() => {
  lastUsed.value = null;
  cleanup();
  vi.clearAllMocks();
});

function setup() {
  const user = userEvent.setup();
  render(<SocialSignInButtons providers={["github"]} />);
  return {
    user,
    github: screen.getByRole("button", { name: "Continue with GitHub" }),
  };
}

describe("SocialSignInButtons", () => {
  it("renders a button per provider, then an 'or' divider", () => {
    setup();

    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.getByRole("separator").textContent).toContain("or");
  });

  it("renders no provider buttons for an empty list", () => {
    render(<SocialSignInButtons providers={[]} />);

    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("starts GitHub sign-in with safe callback URLs", async () => {
    signInSocial.mockResolvedValue({ data: { url: "x" }, error: null });
    const { user, github } = setup();

    await user.click(github);

    expect(signInSocial).toHaveBeenCalledWith({
      provider: "github",
      callbackURL: "/dashboard",
      errorCallbackURL: "/sign-in",
    });
  });

  it("sends failures back to the page it was started from", async () => {
    navigation.pathname = "/sign-up";
    window.history.replaceState({}, "", "/sign-up");
    signInSocial.mockResolvedValue({ data: { url: "x" }, error: null });
    const { user, github } = setup();

    await user.click(github);

    expect(signInSocial).toHaveBeenCalledWith(
      expect.objectContaining({ errorCallbackURL: "/sign-up" }),
    );
  });

  it("passes on a safe relative callbackURL", async () => {
    window.history.replaceState({}, "", "/sign-in?callbackURL=%2Fsettings");
    signInSocial.mockResolvedValue({ data: { url: "x" }, error: null });
    const { user, github } = setup();

    await user.click(github);

    expect(signInSocial).toHaveBeenCalledWith(
      expect.objectContaining({ callbackURL: "/settings" }),
    );
  });

  it.each(["https://evil.example/phish", "//evil.example", "/\\evil.example"])(
    "replaces an unsafe callbackURL %j with the dashboard (open redirect)",
    async (target) => {
      window.history.replaceState(
        {},
        "",
        `/sign-in?callbackURL=${encodeURIComponent(target)}`,
      );
      signInSocial.mockResolvedValue({ data: { url: "x" }, error: null });
      const { user, github } = setup();

      await user.click(github);

      expect(signInSocial).toHaveBeenCalledWith(
        expect.objectContaining({ callbackURL: "/dashboard" }),
      );
    },
  );

  it("disables the buttons while redirecting, so it can't start twice", async () => {
    signInSocial.mockReturnValue(new Promise(() => {}));
    const { user, github } = setup();

    await user.click(github);

    const busy = screen.getByRole("button", { name: "Redirecting to GitHub…" });
    expect(busy).toHaveProperty("disabled", true);
    await user.click(busy);
    expect(signInSocial).toHaveBeenCalledTimes(1);
  });

  it("shows an API error and re-enables the button", async () => {
    signInSocial.mockResolvedValue({
      data: null,
      error: { message: "Provider not found", status: 404 },
    });
    const { user, github } = setup();

    await user.click(github);

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Provider not found",
    );
    expect(
      screen.getByRole("button", { name: "Continue with GitHub" }),
    ).toHaveProperty("disabled", false);
  });

  it("shows a generic error when the request throws", async () => {
    signInSocial.mockRejectedValue(new TypeError("Failed to fetch"));
    const { user, github } = setup();

    await user.click(github);

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        "Something went wrong. Please try again.",
      ),
    );
  });

  it("shows a message when GitHub sends the user back with an error", () => {
    window.history.replaceState({}, "", "/sign-in?error=access_denied");

    setup();

    expect(screen.getByRole("alert").textContent).toBe(
      "Sign-in was cancelled.",
    );
  });

  it("leaves a failed sign-in link's error to the magic link notice", () => {
    window.history.replaceState(
      {},
      "",
      "/sign-in?via=magic-link&error=INVALID_TOKEN",
    );

    setup();

    expect(screen.getByRole("alert").textContent).toBe("");
  });
});

describe("SocialSignInButtons with GitHub and Google", () => {
  function setupBoth() {
    const user = userEvent.setup();
    render(<SocialSignInButtons providers={["github", "google"]} />);
    return {
      user,
      github: screen.getByRole("button", { name: "Continue with GitHub" }),
      google: screen.getByRole("button", { name: "Continue with Google" }),
    };
  }

  it("shows the Google button next to the GitHub one", () => {
    setupBoth();

    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual([
      "Continue with GitHub",
      "Continue with Google",
    ]);
  });

  it("shows only the Google button when only Google is passed", () => {
    render(<SocialSignInButtons providers={["google"]} />);

    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual([
      "Continue with Google",
    ]);
  });

  it("starts Google sign-in with safe callback URLs", async () => {
    signInSocial.mockResolvedValue({ data: { url: "x" }, error: null });
    const { user, google } = setupBoth();

    await user.click(google);

    expect(signInSocial).toHaveBeenCalledWith({
      provider: "google",
      callbackURL: "/dashboard",
      errorCallbackURL: "/sign-in",
    });
  });

  it("replaces an unsafe callbackURL with the dashboard for Google too", async () => {
    window.history.replaceState(
      {},
      "",
      `/sign-in?callbackURL=${encodeURIComponent("https://evil.example")}`,
    );
    signInSocial.mockResolvedValue({ data: { url: "x" }, error: null });
    const { user, google } = setupBoth();

    await user.click(google);

    expect(signInSocial).toHaveBeenCalledWith(
      expect.objectContaining({ callbackURL: "/dashboard" }),
    );
  });

  it("disables both buttons while redirecting to Google", async () => {
    signInSocial.mockReturnValue(new Promise(() => {}));
    const { user, google } = setupBoth();

    await user.click(google);

    expect(
      screen.getByRole("button", { name: "Redirecting to Google…" }),
    ).toHaveProperty("disabled", true);
    expect(
      screen.getByRole("button", { name: "Continue with GitHub" }),
    ).toHaveProperty("disabled", true);
  });
});

describe("oauthErrorMessage", () => {
  it("is null without an error code", () => {
    expect(oauthErrorMessage(null)).toBeNull();
    expect(oauthErrorMessage("")).toBeNull();
  });

  it("never echoes the code from the URL", () => {
    const injected = "<b>Your account is locked, call 555-0100</b>";

    expect(oauthErrorMessage(injected)).toBe(
      "We couldn't sign you in with that account. Please try again.",
    );
    expect(oauthErrorMessage("state_mismatch")).not.toContain("state_mismatch");
  });
});

describe("SocialSignInButtons last used label", () => {
  it.each([
    ["github", "Continue with GitHub", "Continue with Google"],
    ["google", "Continue with Google", "Continue with GitHub"],
  ])(
    "marks %s, announced with its button and not the other",
    (method, marked, other) => {
      lastUsed.value = method;
      render(<SocialSignInButtons providers={["github", "google"]} />);

      expect(
        screen.getByRole("button", { name: marked, description: "Last used" }),
      ).toBeTruthy();
      expect(
        screen
          .getByRole("button", { name: other })
          .getAttribute("aria-describedby"),
      ).toBeNull();
      expect(screen.getAllByText("Last used")).toHaveLength(1);
    },
  );

  it.each([null, "email", "magic-link", "facebook", "<b>github</b>"])(
    "shows no label on the buttons for %j",
    (value) => {
      lastUsed.value = value;
      render(<SocialSignInButtons providers={["github", "google"]} />);

      expect(screen.queryByText("Last used")).toBeNull();
      expect(document.body.textContent).not.toContain("<b>");
    },
  );
});
