// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CHANGE_EMAIL_CALLBACK_URL } from "@/lib/change-email";
import { ChangeEmailForm } from "./change-email-form";

// The real client would call the network; tests drive its result instead.
// What Better Auth does with the request is proven in
// `src/lib/auth.change-email.test.ts`.
const changeEmail = vi.fn();
vi.mock("@/lib/auth-client", () => ({
  authClient: { changeEmail: (...args: unknown[]) => changeEmail(...args) },
}));

const CURRENT = "ada@example.test";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function setup() {
  const user = userEvent.setup();
  render(<ChangeEmailForm currentEmail={CURRENT} />);
  return {
    user,
    input: () => screen.getByLabelText<HTMLInputElement>("New email address"),
    submit: () => screen.getByRole("button", { name: "Change email" }),
  };
}

describe("ChangeEmailForm", () => {
  it("shows the current address", () => {
    setup();

    expect(screen.getByRole("heading", { name: "Email address" })).toBeTruthy();
    expect(screen.getByText(CURRENT)).toBeTruthy();
  });

  it("sends the new address, lowercased, with the profile page as callback", async () => {
    changeEmail.mockResolvedValue({ data: { status: true }, error: null });
    const { user, input, submit } = setup();

    await user.type(input(), " Grace@Example.TEST ");
    await user.click(submit());

    expect(changeEmail).toHaveBeenCalledWith({
      newEmail: "grace@example.test",
      callbackURL: CHANGE_EMAIL_CALLBACK_URL,
    });
  });

  it("shows the change as pending and keeps the current address", async () => {
    changeEmail.mockResolvedValue({ data: { status: true }, error: null });
    const { user, input, submit } = setup();

    await user.type(input(), "grace@example.test");
    await user.click(submit());

    const status = await screen.findByRole("status");
    expect(status.textContent).toContain("Change pending.");
    expect(status.textContent).toContain("grace@example.test");
    expect(status.textContent).toContain(
      `Until then your email stays ${CURRENT}`,
    );
    expect(screen.queryByLabelText("New email address")).toBeNull();
  });

  it("lets the user start over with another address", async () => {
    changeEmail.mockResolvedValue({ data: { status: true }, error: null });
    const { user, input, submit } = setup();
    await user.type(input(), "grace@example.test");
    await user.click(submit());

    await user.click(
      await screen.findByRole("button", { name: "Use a different address" }),
    );

    expect(input().value).toBe("");
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("refuses an invalid address without calling the server", async () => {
    const { user, input, submit } = setup();

    await user.type(input(), "grace@");
    await user.click(submit());

    expect(changeEmail).not.toHaveBeenCalled();
    expect(input().getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText(/valid email address/)).toBeTruthy();
    expect(document.activeElement).toBe(input());
  });

  it("refuses the current address without calling the server", async () => {
    const { user, input, submit } = setup();

    await user.type(input(), "ADA@example.test");
    await user.click(submit());

    expect(changeEmail).not.toHaveBeenCalled();
    expect(
      screen.getByText("That is already your email address."),
    ).toBeTruthy();
  });

  it("shows a server error and stays on the form", async () => {
    changeEmail.mockResolvedValue({
      data: null,
      error: { status: 429, message: "Too many requests" },
    });
    const { user, input, submit } = setup();

    await user.type(input(), "grace@example.test");
    await user.click(submit());

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Too many requests. Wait a few minutes",
    );
    expect(input().value).toBe("grace@example.test");
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("shows a generic error when the request fails", async () => {
    changeEmail.mockRejectedValue(new Error("offline"));
    const { user, input, submit } = setup();

    await user.type(input(), "grace@example.test");
    await user.click(submit());

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Something went wrong.",
    );
  });
});
