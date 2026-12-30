// @vitest-environment jsdom
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PASSKEY_NAME_MAX_LENGTH, PASSKEY_NAME_MESSAGE } from "@/lib/passkey";
import { PasskeySettings, type PasskeyRow } from "./passkey-settings";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

// The real client would run WebAuthn and call the network; tests drive its
// result instead. The server side is proven in `auth.passkey.test.ts`.
const addPasskey = vi.fn();
const deletePasskey = vi.fn();
vi.mock("@/lib/auth-client", () => ({
  authClient: {
    passkey: {
      addPasskey: (...args: unknown[]) => addPasskey(...args),
      deletePasskey: (...args: unknown[]) => deletePasskey(...args),
    },
  },
}));

const LAPTOP: PasskeyRow = {
  id: "pk-laptop",
  label: "Work laptop",
  addedAt: "2026-12-26T17:30:00.000Z",
  addedLabel: "Dec 26, 2026, 5:30 PM UTC",
  synced: true,
};
const KEY: PasskeyRow = {
  id: "pk-key",
  label: "Security key",
  addedAt: null,
  addedLabel: null,
  synced: false,
};

beforeEach(() => {
  vi.stubGlobal("PublicKeyCredential", function PublicKeyCredential() {});
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

function setup(rows: PasskeyRow[] = []) {
  const user = userEvent.setup();
  render(<PasskeySettings rows={rows} />);
  return { user };
}

function item(label: string) {
  const row = screen
    .getAllByRole("listitem")
    .find((li) => li.textContent?.includes(label));
  if (!row) throw new Error(`no row for ${label}`);
  return within(row);
}

describe("PasskeySettings list", () => {
  it("shows each passkey with when it was added and whether it syncs", () => {
    setup([LAPTOP, KEY]);

    const laptop = item("Work laptop");
    expect(laptop.getByText("Synced")).toBeTruthy();
    expect(
      laptop.getByText(LAPTOP.addedLabel ?? "").getAttribute("datetime"),
    ).toBe(LAPTOP.addedAt);

    const key = item("Security key");
    expect(key.queryByText("Synced")).toBeNull();
    expect(key.queryByText(/Added/)).toBeNull();
  });

  it("says so when there are none", () => {
    setup([]);

    expect(screen.getByText("You have no passkeys yet.")).toBeTruthy();
  });

  it("deletes a passkey and reloads the list", async () => {
    deletePasskey.mockResolvedValue({ data: { status: true }, error: null });
    const { user } = setup([LAPTOP, KEY]);

    await user.click(
      screen.getByRole("button", { name: "Delete the passkey Work laptop" }),
    );

    expect(deletePasskey).toHaveBeenCalledWith({ id: "pk-laptop" });
    expect(refresh).toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toBe(
      "Deleted the passkey “Work laptop”.",
    );
  });

  it("shows the error when deleting fails", async () => {
    deletePasskey.mockResolvedValue({
      data: null,
      error: { status: 401, code: "UNAUTHORIZED", message: "Unauthorized" },
    });
    const { user } = setup([LAPTOP]);

    await user.click(
      screen.getByRole("button", { name: "Delete the passkey Work laptop" }),
    );

    expect(screen.getByRole("alert").textContent).toBe("Unauthorized");
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe("PasskeySettings add form", () => {
  it("adds a passkey with the trimmed name and reloads the list", async () => {
    addPasskey.mockResolvedValue({ data: { id: "pk-new" }, error: null });
    const { user } = setup();

    await user.type(screen.getByLabelText("Name"), "  Home desktop ");
    await user.click(screen.getByRole("button", { name: "Add passkey" }));

    expect(addPasskey).toHaveBeenCalledWith({ name: "Home desktop" });
    expect(refresh).toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toBe(
      "Added the passkey “Home desktop”.",
    );
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("");
  });

  it("asks for a name before starting", async () => {
    const { user } = setup();

    await user.click(screen.getByRole("button", { name: "Add passkey" }));

    const field = screen.getByLabelText("Name");
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText(PASSKEY_NAME_MESSAGE)).toBeTruthy();
    expect(document.activeElement).toBe(field);
    expect(addPasskey).not.toHaveBeenCalled();
  });

  it(`limits the name to ${PASSKEY_NAME_MAX_LENGTH} characters`, () => {
    setup();

    expect(screen.getByLabelText("Name").getAttribute("maxlength")).toBe(
      String(PASSKEY_NAME_MAX_LENGTH),
    );
  });

  it("shows a note, not an error, when the user closes the browser's dialog", async () => {
    addPasskey.mockResolvedValue({
      data: null,
      error: {
        code: "ERROR_CEREMONY_ABORTED",
        message: "Registration cancelled",
      },
    });
    const { user } = setup();

    await user.type(screen.getByLabelText("Name"), "Phone");
    await user.click(screen.getByRole("button", { name: "Add passkey" }));

    expect(screen.getByRole("status").textContent).toBe(
      "No passkey was added.",
    );
    expect(screen.getByRole("alert").textContent).toBe("");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("explains a session that is too old to add a passkey", async () => {
    addPasskey.mockResolvedValue({
      data: null,
      error: { status: 403, code: "SESSION_NOT_FRESH", message: "Not fresh" },
    });
    const { user } = setup();

    await user.type(screen.getByLabelText("Name"), "Phone");
    await user.click(screen.getByRole("button", { name: "Add passkey" }));

    expect(screen.getByRole("alert").textContent).toMatch(
      /sign in again before adding a passkey/,
    );
  });

  it("keeps the button disabled while the device is asked", async () => {
    let finish: (value: unknown) => void = () => {};
    addPasskey.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const { user } = setup();

    await user.type(screen.getByLabelText("Name"), "Phone");
    await user.click(screen.getByRole("button", { name: "Add passkey" }));

    const button = screen.getByRole("button", {
      name: "Waiting for your device…",
    });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    finish({ data: { id: "pk" }, error: null });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Add passkey" })).toBeTruthy(),
    );
  });

  it("is replaced by a note in a browser without passkeys", () => {
    vi.unstubAllGlobals();
    vi.stubGlobal("PublicKeyCredential", undefined);
    setup([LAPTOP]);

    expect(screen.queryByRole("button", { name: "Add passkey" })).toBeNull();
    expect(
      screen.getByText(/This browser cannot create passkeys/),
    ).toBeTruthy();
    // Existing passkeys can still be deleted.
    expect(
      screen.getByRole("button", { name: "Delete the passkey Work laptop" }),
    ).toBeTruthy();
  });
});
