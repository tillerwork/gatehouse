import { describe, expect, it, vi } from "vitest";
import { createConsoleMailer } from "@/lib/mail/console";
import { createMemoryMailer } from "@/lib/mail/memory";
import {
  TEST_MAIL_ENDPOINT_PATH,
  handleTestMailRequest,
  testEndpointsEnabled,
} from "./test-mail-endpoint";

const verification = {
  to: "ada@example.test",
  subject: "Verify your email for Gatehouse",
  text: "Open http://localhost:3000/api/auth/verify-email?token=secret-token-123",
};

function request(query = `?to=${encodeURIComponent(verification.to)}`) {
  return new Request(`http://localhost:3000${TEST_MAIL_ENDPOINT_PATH}${query}`);
}

async function mailerWithMessage() {
  const mailer = createMemoryMailer();
  await mailer.send(verification);
  return mailer;
}

describe("testEndpointsEnabled", () => {
  it("is on only with E2E_TEST_ENDPOINTS and the memory mailer", () => {
    expect(
      testEndpointsEnabled({
        E2E_TEST_ENDPOINTS: true,
        MAIL_PROVIDER: "memory",
      }),
    ).toBe(true);
  });

  it("is off by default, even with the memory mailer", () => {
    expect(
      testEndpointsEnabled({
        E2E_TEST_ENDPOINTS: false,
        MAIL_PROVIDER: "memory",
      }),
    ).toBe(false);
  });

  it("is off with any mailer that delivers mail, even when asked for", () => {
    expect(
      testEndpointsEnabled({
        E2E_TEST_ENDPOINTS: true,
        MAIL_PROVIDER: "console",
      }),
    ).toBe(false);
  });
});

describe("handleTestMailRequest when disabled", () => {
  it("answers 404 and never shows captured mail", async () => {
    const mailer = await mailerWithMessage();
    const response = handleTestMailRequest(request(), {
      enabled: false,
      mailer,
    });

    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.text()).not.toContain("secret-token-123");
  });

  it("answers 404 when the mailer does not capture mail", async () => {
    const log = vi.fn();
    const response = handleTestMailRequest(request(), {
      enabled: true,
      mailer: createConsoleMailer({ log }),
    });

    expect(response.status).toBe(404);
  });
});

describe("handleTestMailRequest when enabled", () => {
  it("returns the latest message sent to the address", async () => {
    const mailer = await mailerWithMessage();
    await mailer.send({ ...verification, to: "eve@example.test", text: "x" });
    await mailer.send({ ...verification, text: "newest", html: "<p>n</p>" });

    const response = handleTestMailRequest(request(), {
      enabled: true,
      mailer,
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      to: verification.to,
      subject: verification.subject,
      text: "newest",
      html: "<p>n</p>",
    });
  });

  it("answers 400 without an address", async () => {
    const mailer = await mailerWithMessage();
    for (const query of ["", "?to=", "?to=%20"]) {
      const response = handleTestMailRequest(request(query), {
        enabled: true,
        mailer,
      });
      expect(response.status).toBe(400);
    }
  });

  it("answers 404 when nothing was sent to the address", async () => {
    const mailer = await mailerWithMessage();
    const response = handleTestMailRequest(request("?to=nobody@example.test"), {
      enabled: true,
      mailer,
    });

    expect(response.status).toBe(404);
  });
});
