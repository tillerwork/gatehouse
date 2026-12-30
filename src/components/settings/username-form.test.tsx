// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UsernameForm } from "./username-form";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

// The real client would call the network; tests drive its result instead.
// What the server does with the request is proven in
// `src/lib/auth.username.test.ts`.
const updateUser = vi.fn();
vi.mock("@/lib/auth-client", () => ({
  authClient: { updateUser: (...args: unknown[]) => updateUser(...args) },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function setup(username: string | null = null) {
  const user = userEvent.setup();
  render(<UsernameForm username={username} />);
  return {
    user,
    input: () =>
      screen.getByLabelText<HTMLInputElement>("Username", {
        selector: "input",
      }),
    save: () => screen.getByRole("button", { name: "Save username" }),
    status: () => screen.getByRole("status"),
  };
}

describe("UsernameForm", () => {
  it("starts empty for a user without a username, and with it otherwise", () => {
    const empty = setup();
    expect(screen.getByRole("heading", { name: "Username" })).toBeTruthy();
    expect(empty.input().value).toBe("");
    expect(screen.getByText(/Pick a username/)).toBeTruthy();
    cleanup();

    const saved = setup("ada_l");
    expect(saved.input().value).toBe("ada_l");
    expect(screen.getByText(/You can sign in with your username/)).toBeTruthy();
  });

  it("labels the field, describes the rules and sets autocomplete hints", () => {
    const { input } = setup();

    expect(input().getAttribute("autocomplete")).toBe("username");
    expect(input().getAttribute("autocapitalize")).toBe("none");
    expect(input().getAttribute("aria-describedby")).toBeTruthy();
    const hint = document.getElementById(
      input().getAttribute("aria-describedby")!.split(" ")[0],
    );
    expect(hint?.textContent).toMatch(/3 to 30/);
  });

  it("saves the name in lower case, says so and refreshes the server pages", async () => {
    updateUser.mockResolvedValue({ data: { status: true }, error: null });
    const { user, input, save, status } = setup();

    await user.type(input(), "  Ada.Lovelace ");
    await user.click(save());

    expect(updateUser).toHaveBeenCalledWith({ username: "ada.lovelace" });
    await waitFor(() => expect(status().textContent).toBe("Username saved."));
    expect(input().value).toBe("ada.lovelace");
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["", "Enter a username."],
    ["ab", "Use at least 3 characters."],
    ["ada lovelace", "Use only letters"],
    ["admin", "That username is reserved. Try another."],
  ])(
    "checks %j before sending and focuses the field",
    async (typed, message) => {
      const { user, input, save } = setup();

      if (typed) await user.type(input(), typed);
      await user.click(save());

      expect(screen.getByText(new RegExp(`^${message}`))).toBeTruthy();
      expect(input().getAttribute("aria-invalid")).toBe("true");
      expect(document.activeElement).toBe(input());
      expect(updateUser).not.toHaveBeenCalled();
    },
  );

  it("says when the name is taken and moves focus to the message", async () => {
    updateUser.mockResolvedValue({
      data: null,
      error: {
        status: 400,
        code: "USERNAME_IS_ALREADY_TAKEN",
        message: "Username is already taken. Please try another.",
      },
    });
    const { user, input, save, status } = setup();

    await user.type(input(), "ada_l");
    await user.click(save());

    const alert = await screen.findByRole("alert");
    await waitFor(() =>
      expect(alert.textContent).toBe("That username is taken. Try another."),
    );
    expect(alert.contains(document.activeElement)).toBe(true);
    expect(status().textContent).toBe("");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("shows a generic message when the request throws", async () => {
    updateUser.mockRejectedValue(new TypeError("Failed to fetch"));
    const { user, input, save } = setup();

    await user.type(input(), "ada_l");
    await user.click(save());

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        "Something went wrong. Please try again.",
      ),
    );
  });

  it("marks the button busy while saving", async () => {
    let resolve!: (value: unknown) => void;
    updateUser.mockReturnValue(new Promise((r) => (resolve = r)));
    const { user, input, save } = setup();

    await user.type(input(), "ada_l");
    await user.click(save());

    const busy = screen.getByRole("button", { name: "Saving…" });
    expect(busy.getAttribute("aria-busy")).toBe("true");
    expect(busy).toHaveProperty("disabled", true);

    resolve({ data: { status: true }, error: null });
    await screen.findByRole("button", { name: "Save username" });
  });
});
