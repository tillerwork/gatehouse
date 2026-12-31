// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PasskeySignIn } from "./passkey-sign-in";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

// The real client would run WebAuthn and call the network; tests drive its
// result instead. The server side is proven in `auth.passkey.test.ts`.
const signInPasskey = vi.fn();
// The cookie value `authClient.getLastUsedLoginMethod()` returns.
const lastUsed = vi.hoisted(() => ({ value: null as string | null }));
vi.mock("@/lib/auth-client", () => ({
  authClient: {
    signIn: { passkey: (...args: unknown[]) => signInPasskey(...args) },
    getLastUsedLoginMethod: () => lastUsed.value,
  },
}));

const BUTTON = { name: "Sign in with a passkey" };

beforeEach(() => {
  window.history.replaceState({}, "", "/sign-in");
  vi.stubGlobal("PublicKeyCredential", function PublicKeyCredential() {});
});

afterEach(() => {
  lastUsed.value = null;
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

function setup() {
  const user = userEvent.setup();
  render(<PasskeySignIn />);
  return { user, click: () => user.click(screen.getByRole("button", BUTTON)) };
}

describe("PasskeySignIn", () => {
  it("is hidden in a browser without passkeys", () => {
    vi.unstubAllGlobals();
    vi.stubGlobal("PublicKeyCredential", undefined);
    render(<PasskeySignIn />);

    expect(screen.queryByRole("button", BUTTON)).toBeNull();
  });

  it("signs in and goes to the dashboard by default", async () => {
    signInPasskey.mockResolvedValue({ data: { session: {} }, error: null });
    const { click } = setup();

    await click();

    expect(signInPasskey).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith("/dashboard");
  });

  it("goes back to the page the user was trying to reach", async () => {
    window.history.replaceState({}, "", "/sign-in?callbackURL=%2Fsettings");
    signInPasskey.mockResolvedValue({ data: { session: {} }, error: null });
    const { click } = setup();

    await click();

    expect(push).toHaveBeenCalledWith("/settings");
  });

  it("never follows a callback to another site", async () => {
    window.history.replaceState(
      {},
      "",
      "/sign-in?callbackURL=https%3A%2F%2Fevil.example%2F",
    );
    signInPasskey.mockResolvedValue({ data: { session: {} }, error: null });
    const { click } = setup();

    await click();

    expect(push).toHaveBeenCalledWith("/dashboard");
  });

  it("shows a note, not an error, when the user closes the dialog", async () => {
    signInPasskey.mockResolvedValue({
      data: null,
      error: { code: "ERROR_CEREMONY_ABORTED", message: "Auth cancelled" },
    });
    const { click } = setup();

    await click();

    expect(screen.getByRole("status").textContent).toBe(
      "Passkey sign-in was cancelled.",
    );
    expect(screen.getByRole("alert").textContent).toBe("");
    expect(push).not.toHaveBeenCalled();
  });

  it("explains a passkey that is on no account", async () => {
    signInPasskey.mockResolvedValue({
      data: null,
      error: { status: 401, code: "PASSKEY_NOT_FOUND", message: "Not found" },
    });
    const { click } = setup();

    await click();

    expect(screen.getByRole("alert").textContent).toMatch(
      /not on any account here/,
    );
    expect(screen.getByRole("button", BUTTON)).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
  });

  it("shows the rate limit message after too many tries", async () => {
    signInPasskey.mockResolvedValue({
      data: null,
      error: { status: 429, message: "Too many requests" },
    });
    const { click } = setup();

    await click();

    expect(screen.getByRole("alert").textContent).toBe(
      "Too many attempts. Wait a moment and try again.",
    );
  });

  it("shows a generic error when the request fails", async () => {
    signInPasskey.mockRejectedValue(new Error("network down"));
    const { click } = setup();

    await click();

    expect(screen.getByRole("alert").textContent).toBe(
      "Something went wrong. Please try again.",
    );
  });
});

describe("PasskeySignIn last used label", () => {
  it("marks the passkey button when a passkey was used last", () => {
    lastUsed.value = "passkey";
    render(<PasskeySignIn />);

    expect(
      screen.getByRole("button", { ...BUTTON, description: "Last used" }),
    ).toBeTruthy();
  });

  it.each([null, "email", "Passkey"])("shows no label for %j", (value) => {
    lastUsed.value = value;
    render(<PasskeySignIn />);

    expect(screen.getByRole("button", BUTTON)).toBeTruthy();
    expect(screen.queryByText("Last used")).toBeNull();
  });
});
