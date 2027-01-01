// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DeviceApproval } from "./device-approval";

// The real client would call the network; tests drive its result instead.
// Who may look up, approve and deny a code is proven in
// `src/lib/auth.device-authorization.test.ts`.
const lookUp = vi.fn();
const approve = vi.fn();
const deny = vi.fn();
vi.mock("@/lib/auth-client", () => {
  const device = Object.assign((...args: unknown[]) => lookUp(...args), {
    approve: (...args: unknown[]) => approve(...args),
    deny: (...args: unknown[]) => deny(...args),
  });
  return { authClient: { device } };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const PENDING = {
  data: {
    user_code: "ABCDEFGH",
    status: "pending",
    client_id: "gatehouse-cli",
  },
  error: null,
};

function setup(initialCode?: string) {
  const user = userEvent.setup();
  render(
    <DeviceApproval initialCode={initialCode} signedInAs="ada@example.test" />,
  );
  const field = () => screen.getByLabelText("Device code");
  return {
    user,
    field,
    type: (text: string) => user.type(field(), text),
    next: () => user.click(screen.getByRole("button", { name: "Continue" })),
  };
}

describe("DeviceApproval", () => {
  it("fills in the code from the link but sends nothing until asked", () => {
    const { field } = setup("abcdefgh");

    expect((field() as HTMLInputElement).value).toBe("ABCD-EFGH");
    expect(lookUp).not.toHaveBeenCalled();
    expect(approve).not.toHaveBeenCalled();
  });

  it("checks the code before sending it", async () => {
    const { type, next, field } = setup();

    await next();
    expect(
      screen.getByText("Enter the code shown on your device."),
    ).toBeTruthy();
    await type("abc");
    await next();

    expect(field().getAttribute("aria-invalid")).toBe("true");
    expect(field().getAttribute("aria-describedby")).toContain(
      "device-user-code-error",
    );
    expect(lookUp).not.toHaveBeenCalled();
  });

  it("shows which client asked, then approves", async () => {
    lookUp.mockResolvedValue(PENDING);
    approve.mockResolvedValue({ data: { success: true }, error: null });
    const { user, type, next } = setup();

    await type("abcd-efgh");
    await next();

    expect(lookUp).toHaveBeenCalledWith({ query: { user_code: "ABCDEFGH" } });
    expect(await screen.findByText("Gatehouse CLI")).toBeTruthy();
    expect(screen.getByText("ABCD-EFGH")).toBeTruthy();
    expect(approve).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Approve" }));

    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(
        "Gatehouse CLI is signed in as ada@example.test. You can close this page and go back to your device.",
      ),
    );
    expect(approve).toHaveBeenCalledWith({ userCode: "ABCDEFGH" });
    expect(deny).not.toHaveBeenCalled();
  });

  it("denies and says the device was not signed in", async () => {
    lookUp.mockResolvedValue(PENDING);
    deny.mockResolvedValue({ data: { success: true }, error: null });
    const { user, next } = setup("ABCDEFGH");

    await next();
    await user.click(await screen.findByRole("button", { name: "Deny" }));

    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(
        "You denied the request from Gatehouse CLI. It was not signed in.",
      ),
    );
    expect(deny).toHaveBeenCalledWith({ userCode: "ABCDEFGH" });
    expect(approve).not.toHaveBeenCalled();
  });

  it("never shows an unknown client id as text", async () => {
    lookUp.mockResolvedValue({
      data: { ...PENDING.data, client_id: "<b>Trusted Bank</b>" },
      error: null,
    });
    const { next } = setup("ABCDEFGH");

    await next();

    expect(await screen.findByText("Unknown client")).toBeTruthy();
    expect(document.body.textContent).not.toContain("Trusted Bank");
  });

  it("offers no approval for a code someone else claimed", async () => {
    lookUp.mockResolvedValue({
      data: { user_code: "ABCDEFGH", status: "pending" },
      error: null,
    });
    const { next } = setup("ABCDEFGH");

    await next();

    expect((await screen.findByRole("alert")).textContent).toMatch(
      /another account/,
    );
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("offers no approval for a code already answered", async () => {
    lookUp.mockResolvedValue({
      data: { ...PENDING.data, status: "approved" },
      error: null,
    });
    const { next } = setup("ABCDEFGH");

    await next();

    expect((await screen.findByRole("alert")).textContent).toMatch(
      /already approved or denied/,
    );
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("explains an expired code and moves focus to the message", async () => {
    lookUp.mockResolvedValue({
      data: null,
      error: { status: 400, error: "expired_token" },
    });
    const { next } = setup("ABCDEFGH");

    await next();

    const alert = await screen.findByRole("alert");
    await waitFor(() => expect(alert.textContent).toMatch(/has expired/));
    expect(document.activeElement?.textContent).toMatch(/has expired/);
  });

  it("keeps the approval open when approving fails", async () => {
    lookUp.mockResolvedValue(PENDING);
    approve.mockResolvedValue({
      data: null,
      error: { status: 401, error: "unauthorized" },
    });
    const { user, next } = setup("ABCDEFGH");

    await next();
    await user.click(await screen.findByRole("button", { name: "Approve" }));

    expect((await screen.findByRole("alert")).textContent).toMatch(
      /session has ended/,
    );
    expect(screen.getByRole("button", { name: "Approve" })).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows the generic message when the request throws", async () => {
    lookUp.mockRejectedValue(new Error("network down"));
    const { next } = setup("ABCDEFGH");

    await next();

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).not.toBe(""),
    );
    expect(document.body.textContent).not.toContain("network down");
  });
});
