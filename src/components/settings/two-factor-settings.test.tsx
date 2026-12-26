// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TwoFactorSettings } from "./two-factor-settings";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

// The real client would call the network; tests drive its result instead.
const enable = vi.fn();
const verifyTotp = vi.fn();
const disable = vi.fn();
const generateBackupCodes = vi.fn();
vi.mock("@/lib/auth-client", () => ({
  authClient: {
    twoFactor: {
      enable: (...args: unknown[]) => enable(...args),
      verifyTotp: (...args: unknown[]) => verifyTotp(...args),
      disable: (...args: unknown[]) => disable(...args),
      generateBackupCodes: (...args: unknown[]) => generateBackupCodes(...args),
    },
  },
}));

const TOTP_URI =
  "otpauth://totp/Gatehouse:ada%40example.test?secret=JBSWY3DPEHPK3PXP&issuer=Gatehouse&digits=6&period=30";
const CODES = ["aaaaa-11111", "bbbbb-22222", "ccccc-33333"];

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function setup(props: { enabled: boolean; hasPassword?: boolean }) {
  const user = userEvent.setup();
  render(<TwoFactorSettings hasPassword={true} {...props} />);
  return { user };
}

async function confirmPassword(
  user: ReturnType<typeof userEvent.setup>,
  button: string,
  password = "my password",
) {
  await user.type(screen.getByLabelText("Password"), password);
  await user.click(screen.getByRole("button", { name: button }));
}

describe("TwoFactorSettings when off", () => {
  it("offers to turn it on", () => {
    setup({ enabled: false });

    expect(screen.getByText("Off")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Turn on two-factor authentication" }),
    ).toBeTruthy();
  });

  it("explains why it is not available without a password", () => {
    setup({ enabled: false, hasPassword: false });

    expect(
      screen.queryByRole("button", {
        name: "Turn on two-factor authentication",
      }),
    ).toBeNull();
    expect(screen.getByText(/set a password first/)).toBeTruthy();
  });

  it("asks for the password before setup and shows a wrong one", async () => {
    enable.mockResolvedValue({
      data: null,
      error: { status: 400, code: "INVALID_PASSWORD" },
    });
    const { user } = setup({ enabled: false });

    await user.click(
      screen.getByRole("button", { name: "Turn on two-factor authentication" }),
    );
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByText("Enter your password.")).toBeTruthy();
    expect(enable).not.toHaveBeenCalled();

    await confirmPassword(user, "Continue", "wrong");

    expect(enable).toHaveBeenCalledWith({ password: "wrong" });
    expect((await screen.findByRole("alert")).textContent).toBe(
      "That password is not right.",
    );
  });

  it("shows the QR code, the key and the backup codes, then turns on with a code", async () => {
    enable.mockResolvedValue({
      data: { method: "totp", totpURI: TOTP_URI, backupCodes: CODES },
      error: null,
    });
    verifyTotp.mockResolvedValue({ data: { status: true }, error: null });
    const { user } = setup({ enabled: false });

    await user.click(
      screen.getByRole("button", { name: "Turn on two-factor authentication" }),
    );
    await confirmPassword(user, "Continue");

    const qr = await screen.findByRole("img", { name: /QR code/ });
    expect(qr.getAttribute("src")).toMatch(/^data:image\/svg\+xml/);
    expect(screen.getByText("JBSW Y3DP EHPK 3PXP")).toBeTruthy();
    const list = screen.getByRole("list", { name: "Backup codes" });
    expect(
      within(list)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(CODES);
    expect(screen.getByText(/will not be shown again/)).toBeTruthy();

    await user.type(screen.getByLabelText("Authentication code"), "123456");
    await user.click(screen.getByRole("button", { name: "Turn on" }));

    expect(verifyTotp).toHaveBeenCalledWith({ code: "123456" });
    expect((await screen.findByRole("status")).textContent).toMatch(
      /Two-factor authentication is on/,
    );
    expect(screen.getByText("On")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Backup codes" })).toBeNull();
    expect(refresh).toHaveBeenCalled();
  });

  it("stays off when the setup code is wrong", async () => {
    enable.mockResolvedValue({
      data: { method: "totp", totpURI: TOTP_URI, backupCodes: CODES },
      error: null,
    });
    verifyTotp.mockResolvedValue({
      data: null,
      error: { status: 401, code: "INVALID_CODE" },
    });
    const { user } = setup({ enabled: false });

    await user.click(
      screen.getByRole("button", { name: "Turn on two-factor authentication" }),
    );
    await confirmPassword(user, "Continue");
    await user.type(
      await screen.findByLabelText("Authentication code"),
      "000000",
    );
    await user.click(screen.getByRole("button", { name: "Turn on" }));

    expect((await screen.findByRole("alert")).textContent).toMatch(
      /code is not right/,
    );
    expect(refresh).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByText("Off")).toBeTruthy();
  });
});

describe("TwoFactorSettings when on", () => {
  it("makes new backup codes after the password, and shows them once", async () => {
    generateBackupCodes.mockResolvedValue({
      data: { status: true, backupCodes: CODES },
      error: null,
    });
    const { user } = setup({ enabled: true });

    await user.click(
      screen.getByRole("button", { name: "Make new backup codes" }),
    );
    await confirmPassword(user, "Make new codes");

    expect(generateBackupCodes).toHaveBeenCalledWith({
      password: "my password",
    });
    const list = await screen.findByRole("list", { name: "Backup codes" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(CODES.length);

    await user.click(screen.getByRole("button", { name: "I saved my codes" }));
    expect(screen.queryByRole("list", { name: "Backup codes" })).toBeNull();
  });

  it("turns off after the password", async () => {
    disable.mockResolvedValue({ data: { status: true }, error: null });
    const { user } = setup({ enabled: true });

    await user.click(
      screen.getByRole("button", {
        name: "Turn off two-factor authentication",
      }),
    );
    await confirmPassword(user, "Turn off");

    expect(disable).toHaveBeenCalledWith({ password: "my password" });
    expect((await screen.findByRole("status")).textContent).toBe(
      "Two-factor authentication is off.",
    );
    expect(screen.getByText("Off")).toBeTruthy();
    expect(refresh).toHaveBeenCalled();
  });

  it("asks for a fresh sign-in when the session is too old", async () => {
    disable.mockResolvedValue({
      data: null,
      error: { status: 403, code: "SESSION_NOT_FRESH" },
    });
    const { user } = setup({ enabled: true });

    await user.click(
      screen.getByRole("button", {
        name: "Turn off two-factor authentication",
      }),
    );
    await confirmPassword(user, "Turn off");

    expect((await screen.findByRole("alert")).textContent).toMatch(
      /sign in again/,
    );
    expect(refresh).not.toHaveBeenCalled();
  });

  it("shows a generic error when the request throws", async () => {
    disable.mockRejectedValue(new TypeError("Failed to fetch"));
    const { user } = setup({ enabled: true });

    await user.click(
      screen.getByRole("button", {
        name: "Turn off two-factor authentication",
      }),
    );
    await confirmPassword(user, "Turn off");

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Something went wrong. Please try again.",
    );
  });
});
