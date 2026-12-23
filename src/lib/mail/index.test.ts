import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// `server-only` throws outside a React Server environment; Vitest is not one.
vi.mock("server-only", () => ({}));

const validEnv = {
  BETTER_AUTH_URL: "http://localhost:3000",
  BETTER_AUTH_SECRET: "a".repeat(32),
  DATABASE_URL: "postgres://postgres:postgres@localhost:5432/gatehouse",
};

async function loadMailModule(provider: string | undefined) {
  vi.stubEnv("MAIL_PROVIDER", provider);
  vi.resetModules();
  return import("./index");
}

beforeEach(() => {
  for (const [key, value] of Object.entries(validEnv)) vi.stubEnv(key, value);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("createMailer", () => {
  it("builds a console mailer for console", async () => {
    const { createMailer } = await loadMailModule(undefined);
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const mailer = createMailer("console");
    await mailer.send({ to: "a@example.com", subject: "Hi", text: "x" });

    expect(info).toHaveBeenCalledTimes(1);
    expect("messages" in mailer).toBe(false);
  });

  it("builds a memory mailer for memory", async () => {
    const { createMailer } = await loadMailModule(undefined);
    const mailer = createMailer("memory");
    await mailer.send({ to: "a@example.com", subject: "Hi", text: "x" });

    expect("messages" in mailer && mailer.messages).toHaveLength(1);
  });
});

describe("mailer", () => {
  it("defaults to the console mailer when MAIL_PROVIDER is unset", async () => {
    const { mailer } = await loadMailModule(undefined);
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await mailer.send({ to: "a@example.com", subject: "Hi", text: "x" });

    expect(info).toHaveBeenCalledTimes(1);
  });

  it("treats a blank MAIL_PROVIDER as unset", async () => {
    const { mailer } = await loadMailModule("");
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await mailer.send({ to: "a@example.com", subject: "Hi", text: "x" });

    expect(info).toHaveBeenCalledTimes(1);
  });

  it("uses the memory mailer when MAIL_PROVIDER=memory", async () => {
    const { mailer } = await loadMailModule("memory");
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await mailer.send({ to: "a@example.com", subject: "Hi", text: "x" });

    expect(info).not.toHaveBeenCalled();
    expect("messages" in mailer && mailer.messages).toEqual([
      { to: "a@example.com", subject: "Hi", text: "x" },
    ]);
  });

  it("fails fast on an unknown MAIL_PROVIDER", async () => {
    await expect(loadMailModule("sendgrid")).rejects.toThrow(
      "MAIL_PROVIDER: must be one of: console, memory",
    );
  });
});
