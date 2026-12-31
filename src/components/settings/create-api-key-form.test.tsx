// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CreateApiKeyForm } from "./create-api-key-form";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

// The real client would call the network; tests drive its result instead.
const createKey = vi.fn();
vi.mock("@/lib/auth-client", () => ({
  authClient: {
    apiKey: { create: (...args: unknown[]) => createKey(...args) },
  },
}));

const NEW_KEY = `gth_${"a".repeat(64)}`;

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function setup() {
  const user = userEvent.setup();
  render(<CreateApiKeyForm />);
  return {
    user,
    name: () => screen.getByLabelText("Name"),
    expiry: () => screen.getByLabelText("Expires") as HTMLSelectElement,
    submit: () =>
      user.click(screen.getByRole("button", { name: "Create key" })),
  };
}

describe("CreateApiKeyForm", () => {
  it("is a labelled form with a name and an expiry defaulting to 90 days", () => {
    const { name, expiry } = setup();

    expect(screen.getByRole("form", { name: "Create a key" })).toBeTruthy();
    expect(name().getAttribute("autocomplete")).toBe("off");
    expect(expiry().value).toBe("90");
    expect([...expiry().options].map((o) => o.textContent)).toEqual([
      "30 days",
      "90 days",
      "1 year",
      "Never",
    ]);
  });

  it("checks the name before sending anything", async () => {
    const { user, name, submit } = setup();

    await user.type(name(), "   ");
    await submit();

    expect(createKey).not.toHaveBeenCalled();
    expect(name().getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("Give the key a name.")).toBeTruthy();
    expect(document.activeElement).toBe(name());
  });

  it("creates the key and shows it once, then hides it for good", async () => {
    createKey.mockResolvedValue({
      data: { id: "key-1", key: NEW_KEY },
      error: null,
    });
    const { user, name, expiry, submit } = setup();

    await user.type(name(), "  Deploy script ");
    await user.selectOptions(expiry(), "never");
    await submit();

    expect(createKey).toHaveBeenCalledWith({
      name: "Deploy script",
      expiresIn: null,
    });
    const shown = await screen.findByLabelText("New API key");
    expect((shown as HTMLInputElement).value).toBe(NEW_KEY);
    expect(shown.hasAttribute("readonly")).toBe(true);
    expect(screen.getByRole("status").textContent).toContain(
      "You will not see it again.",
    );
    expect(refresh).toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Done" }));

    expect(screen.queryByLabelText("New API key")).toBeNull();
    expect(document.body.textContent).not.toContain(NEW_KEY);
    expect(screen.getByRole("form", { name: "Create a key" })).toBeTruthy();
  });

  it("sends the chosen expiry in seconds", async () => {
    createKey.mockResolvedValue({
      data: { id: "key-1", key: NEW_KEY },
      error: null,
    });
    const { user, name, expiry, submit } = setup();

    await user.type(name(), "Monthly");
    await user.selectOptions(expiry(), "30");
    await submit();

    expect(createKey).toHaveBeenCalledWith({
      name: "Monthly",
      expiresIn: 30 * 86_400,
    });
  });

  it("copies the new key", async () => {
    createKey.mockResolvedValue({
      data: { id: "key-1", key: NEW_KEY },
      error: null,
    });
    const { user, name, submit } = setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText");

    await user.type(name(), "Deploy script");
    await submit();
    await user.click(await screen.findByRole("button", { name: "Copy key" }));

    expect(writeText).toHaveBeenCalledWith(NEW_KEY);
    expect(await screen.findByRole("button", { name: "Copied" })).toBeTruthy();
  });

  it("shows the server's error and no key when creating fails", async () => {
    createKey.mockResolvedValue({
      data: null,
      error: { status: 400, message: "Use at most 32 characters." },
    });
    const { user, name, submit } = setup();

    await user.type(name(), "Deploy script");
    await submit();

    const alert = await screen.findByRole("alert");
    await waitFor(() =>
      expect(alert.textContent).toBe("Use at most 32 characters."),
    );
    expect(screen.queryByLabelText("New API key")).toBeNull();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("marks the button busy while the request runs", async () => {
    createKey.mockReturnValue(new Promise(() => {}));
    const { user, name, submit } = setup();

    await user.type(name(), "Deploy script");
    await submit();

    const busy = screen.getByRole("button", { name: "Creating…" });
    expect(busy.getAttribute("aria-busy")).toBe("true");
    expect(busy).toHaveProperty("disabled", true);
  });
});
