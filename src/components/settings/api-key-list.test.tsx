// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ApiKeyRow } from "@/lib/api-keys";
import { ApiKeyList } from "./api-key-list";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

// The real client would call the network; tests drive its result instead.
const deleteKey = vi.fn();
vi.mock("@/lib/auth-client", () => ({
  authClient: {
    apiKey: { delete: (...args: unknown[]) => deleteKey(...args) },
  },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const rows: ApiKeyRow[] = [
  {
    id: "key-1",
    name: "Deploy script",
    start: "gth_abcd…",
    createdAt: "Dec 30, 2026",
    lastUsed: "Never",
    expires: "Expires Mar 30, 2027",
    expired: false,
  },
  {
    id: "key-2",
    name: "Old laptop",
    start: "gth_wxyz…",
    createdAt: "Jan 2, 2026",
    lastUsed: "Feb 1, 2026",
    expires: "Expired Jun 1, 2026",
    expired: true,
  },
];

describe("ApiKeyList", () => {
  it("says when there are no keys", () => {
    render(<ApiKeyList rows={[]} />);

    expect(screen.getByText("No API keys yet.")).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("shows each key's name, start and dates, never more of the key", () => {
    render(<ApiKeyList rows={rows} />);

    const list = screen.getByRole("list", { name: "API keys" });
    expect(list.querySelectorAll("li")).toHaveLength(2);
    expect(screen.getByText("Deploy script")).toBeTruthy();
    expect(screen.getByText("gth_abcd…")).toBeTruthy();
    expect(list.textContent).toContain("Created Dec 30, 2026");
    expect(list.textContent).toContain("Last used Never");
    expect(screen.getByText("Expired Jun 1, 2026")).toBeTruthy();
  });

  it("asks for a second click, then deletes the key and refreshes the page", async () => {
    deleteKey.mockResolvedValue({ data: { success: true }, error: null });
    const user = userEvent.setup();
    render(<ApiKeyList rows={rows} />);

    await user.click(
      screen.getByRole("button", { name: "Delete Deploy script" }),
    );
    expect(deleteKey).not.toHaveBeenCalled();
    await user.click(
      screen.getByRole("button", { name: "Confirm deleting Deploy script" }),
    );

    expect(deleteKey).toHaveBeenCalledWith({ keyId: "key-1" });
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("shows an error and keeps the list when deleting fails", async () => {
    deleteKey.mockResolvedValue({
      data: null,
      error: { status: 404, message: "API Key not found" },
    });
    const user = userEvent.setup();
    render(<ApiKeyList rows={rows} />);

    await user.click(screen.getByRole("button", { name: "Delete Old laptop" }));
    await user.click(
      screen.getByRole("button", { name: "Confirm deleting Old laptop" }),
    );

    const alert = await screen.findByRole("alert");
    await waitFor(() => expect(alert.textContent).toBe("API Key not found"));
    expect(refresh).not.toHaveBeenCalled();
  });
});
