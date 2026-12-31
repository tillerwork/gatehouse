// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MagicLinkForm } from "./magic-link-form";

// The real client would call the network; tests drive its result instead.
const signInMagicLink = vi.fn();
// The cookie value `authClient.getLastUsedLoginMethod()` returns.
const lastUsed = vi.hoisted(() => ({ value: null as string | null }));
vi.mock("@/lib/auth-client", () => ({
  authClient: {
    signIn: {
      magicLink: (...args: unknown[]) => signInMagicLink(...args),
    },
    getLastUsedLoginMethod: () => lastUsed.value,
  },
}));

beforeEach(() => {
  window.history.replaceState({}, "", "/sign-in");
});

afterEach(() => {
  lastUsed.value = null;
  cleanup();
  vi.clearAllMocks();
});

function setup() {
  const user = userEvent.setup();
  render(<MagicLinkForm />);
  return {
    user,
    email: screen.getByLabelText("Email"),
    submit: () =>
      user.click(
        screen.getByRole("button", { name: "Email me a sign-in link" }),
      ),
  };
}

const CONFIRMATION =
  /a sign-in link is on its way\. It works once, for 10 minutes/;

describe("MagicLinkForm", () => {
  it("is a labelled form with an email field and a hint", () => {
    const { email } = setup();

    expect(
      screen.getByRole("form", { name: "Sign in without a password" }),
    ).toBeTruthy();
    expect(email).toHaveProperty("type", "email");
    expect(email.getAttribute("autocomplete")).toBe("email");
    expect(email.getAttribute("aria-describedby")).toBe(
      "magic-link-email-hint",
    );
  });

  it("checks the email before sending anything", async () => {
    const { user, email, submit } = setup();

    await user.type(email, "not-an-email");
    await submit();

    expect(signInMagicLink).not.toHaveBeenCalled();
    expect(email.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(email);
  });

  it("asks for a link with safe redirects and shows the check-your-inbox state", async () => {
    signInMagicLink.mockResolvedValue({ data: { status: true }, error: null });
    const { user, email, submit } = setup();

    await user.type(email, "  ada@example.com ");
    await submit();

    expect(signInMagicLink).toHaveBeenCalledWith({
      email: "ada@example.com",
      callbackURL: "/dashboard",
      errorCallbackURL: "/sign-in?via=magic-link",
    });
    const status = await screen.findByRole("status");
    expect(status.textContent).toContain("Check your inbox");
    expect(status.textContent).toMatch(CONFIRMATION);
    expect(status.textContent).toContain("If ada@example.com has an account");
  });

  it("passes on a safe callbackURL from the page and drops an unsafe one", async () => {
    signInMagicLink.mockResolvedValue({ data: { status: true }, error: null });
    window.history.replaceState(
      {},
      "",
      "/sign-in?callbackURL=%2Fsettings%3Ftab%3D2",
    );
    const { user, email, submit } = setup();
    await user.type(email, "ada@example.com");
    await submit();

    expect(signInMagicLink).toHaveBeenLastCalledWith(
      expect.objectContaining({ callbackURL: "/settings?tab=2" }),
    );

    window.history.replaceState(
      {},
      "",
      "/sign-in?callbackURL=https%3A%2F%2Fevil.example",
    );
    await submit();

    expect(signInMagicLink).toHaveBeenLastCalledWith(
      expect.objectContaining({ callbackURL: "/dashboard" }),
    );
  });

  it("shows a rate-limit error instead of the confirmation", async () => {
    signInMagicLink.mockResolvedValue({
      data: null,
      error: { status: 429, message: "Too many requests" },
    });
    const { user, email, submit } = setup();

    await user.type(email, "ada@example.com");
    await submit();

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        "Too many attempts. Wait a moment and try again.",
      ),
    );
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("shows a generic error when the request throws", async () => {
    signInMagicLink.mockRejectedValue(new Error("offline"));
    const { user, email, submit } = setup();

    await user.type(email, "ada@example.com");
    await submit();

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        "Something went wrong. Please try again.",
      ),
    );
  });

  it("can't send twice while a request is pending", async () => {
    let resolve: (value: unknown) => void = () => {};
    signInMagicLink.mockReturnValue(new Promise((r) => (resolve = r)));
    const { user, email, submit } = setup();

    await user.type(email, "ada@example.com");
    await submit();
    const button = screen.getByRole("button", { name: "Sending…" });
    expect(button).toHaveProperty("disabled", true);
    await user.click(button);

    expect(signInMagicLink).toHaveBeenCalledTimes(1);
    resolve({ data: { status: true }, error: null });
    await screen.findByText("Check your inbox");
  });
});

describe("MagicLinkForm last used label", () => {
  it("marks the send button after a sign-in link was used", () => {
    lastUsed.value = "magic-link";
    render(<MagicLinkForm />);

    expect(
      screen.getByRole("button", {
        name: "Email me a sign-in link",
        description: "Last used",
      }),
    ).toBeTruthy();
  });

  it.each([null, "email", "magic_link"])("shows no label for %j", (value) => {
    lastUsed.value = value;
    render(<MagicLinkForm />);

    expect(screen.queryByText("Last used")).toBeNull();
  });
});
