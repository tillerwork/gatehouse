import { describe, expect, it } from "vitest";
import { escapeHtml, verificationEmail } from "./templates";

const url =
  "http://localhost:3000/api/auth/verify-email?token=abc&callbackURL=%2Fverify-email%3Fstatus%3Dverified";

function build(overrides: Partial<Parameters<typeof verificationEmail>[0]>) {
  return verificationEmail({
    to: "ada@example.com",
    name: "Ada",
    url,
    appName: "Gatehouse",
    expiresInSeconds: 3600,
    ...overrides,
  });
}

describe("escapeHtml", () => {
  it("escapes the characters that matter in HTML", () => {
    expect(escapeHtml(`<a href="x" title='y'>&</a>`)).toBe(
      "&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;",
    );
  });
});

describe("verificationEmail", () => {
  it("addresses the user and carries the link in both parts", () => {
    const message = build({});

    expect(message.to).toBe("ada@example.com");
    expect(message.subject).toBe("Verify your email for Gatehouse");
    expect(message.text).toContain("Hi Ada,");
    expect(message.text).toContain(url);
    expect(message.html).toContain(`href="${escapeHtml(url)}"`);
  });

  it("says how long the link works", () => {
    expect(build({}).text).toContain("works for 1 hour");
    expect(build({ expiresInSeconds: 7200 }).text).toContain("2 hours");
    expect(build({ expiresInSeconds: 900 }).text).toContain("15 minutes");
  });

  it("greets without a name when there is none", () => {
    expect(build({ name: "  " }).text.startsWith("Hi,\n")).toBe(true);
  });

  it("escapes the name in the HTML part but not the text part", () => {
    const message = build({ name: "<b>Eve</b>" });

    expect(message.html).toContain("Hi &lt;b&gt;Eve&lt;/b&gt;,");
    expect(message.html).not.toContain("<b>");
    expect(message.text).toContain("Hi <b>Eve</b>,");
  });

  it("escapes the link inside the href attribute", () => {
    const message = build({ url: 'http://localhost:3000/x?a="><script>' });

    expect(message.html).not.toContain("<script>");
    expect(message.html).toContain("&quot;&gt;&lt;script&gt;");
  });
});
