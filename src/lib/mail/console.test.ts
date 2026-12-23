import { afterEach, describe, expect, it, vi } from "vitest";
import { createConsoleMailer } from "./console";

const message = {
  to: "ada@example.com",
  subject: "Verify your email",
  text: "Open http://localhost:3000/verify?token=secret-token-123",
  html: '<a href="http://localhost:3000/verify?token=secret-token-123">Verify</a>',
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("createConsoleMailer", () => {
  it("logs the recipient, subject and text body outside production", async () => {
    const log = vi.fn();
    await createConsoleMailer({ production: false, log }).send(message);

    expect(log).toHaveBeenCalledTimes(1);
    const line = log.mock.calls[0][0] as string;
    expect(line).toContain("to=ada@example.com");
    expect(line).toContain('subject="Verify your email"');
    expect(line).toContain("token=secret-token-123");
  });

  it("logs only the recipient and subject in production, never the token", async () => {
    const log = vi.fn();
    await createConsoleMailer({ production: true, log }).send(message);

    expect(log).toHaveBeenCalledTimes(1);
    const line = log.mock.calls[0][0] as string;
    expect(line).toBe('[mail] to=ada@example.com subject="Verify your email"');
    expect(line).not.toContain("secret-token-123");
  });

  it("defaults to production mode when NODE_ENV is production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await createConsoleMailer().send(message);

    expect(info).toHaveBeenCalledTimes(1);
    expect(String(info.mock.calls[0][0])).not.toContain("secret-token-123");
  });

  it("prints the body to console.info by default in development", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await createConsoleMailer().send(message);

    expect(String(info.mock.calls[0][0])).toContain("secret-token-123");
  });
});
