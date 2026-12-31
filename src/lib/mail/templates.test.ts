import { describe, expect, it } from "vitest";
import {
  changeEmailEmail,
  escapeHtml,
  invitationEmail,
  magicLinkEmail,
  magicLinkUnavailableEmail,
  passwordResetEmail,
  signInCodeEmail,
  signInCodeUnavailableEmail,
  verificationEmail,
} from "./templates";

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

describe("changeEmailEmail", () => {
  const changeUrl =
    "http://localhost:3000/api/auth/verify-email?token=abc&callbackURL=%2Fsettings%2Fprofile%3Femail%3Dchanged";

  function buildChange(
    overrides: Partial<Parameters<typeof changeEmailEmail>[0]>,
  ) {
    return changeEmailEmail({
      to: "new@example.com",
      name: "Ada",
      url: changeUrl,
      appName: "Gatehouse",
      expiresInSeconds: 3600,
      ...overrides,
    });
  }

  it("goes to the new address and carries the link in both parts", () => {
    const message = buildChange({});

    expect(message.to).toBe("new@example.com");
    expect(message.subject).toBe("Confirm your new email for Gatehouse");
    expect(message.text).toContain("Hi Ada,");
    expect(message.text).toContain(changeUrl);
    expect(message.html).toContain(`href="${escapeHtml(changeUrl)}"`);
  });

  it("says how long the link works and that nothing changes until then", () => {
    const { text } = buildChange({});

    expect(text).toContain("works for 1 hour");
    expect(text).toContain("keeps its current email address");
    expect(text).toContain("you can ignore this email");
  });

  it("escapes the name and the link in the HTML part", () => {
    const message = buildChange({
      name: "<b>Eve</b>",
      url: 'http://localhost:3000/x?a="><script>',
    });

    expect(message.html).not.toContain("<b>");
    expect(message.html).not.toContain("<script>");
    expect(message.html).toContain("Hi &lt;b&gt;Eve&lt;/b&gt;,");
  });
});

describe("passwordResetEmail", () => {
  const resetUrl =
    "http://localhost:3000/api/auth/reset-password/tok123?callbackURL=%2Freset-password";

  function buildReset(
    overrides: Partial<Parameters<typeof passwordResetEmail>[0]> = {},
  ) {
    return passwordResetEmail({
      to: "ada@example.com",
      name: "Ada",
      url: resetUrl,
      appName: "Gatehouse",
      expiresInSeconds: 3600,
      ...overrides,
    });
  }

  it("addresses the user and carries the link in both parts", () => {
    const message = buildReset();

    expect(message.to).toBe("ada@example.com");
    expect(message.subject).toBe("Reset your Gatehouse password");
    expect(message.text).toContain("Hi Ada,");
    expect(message.text).toContain(resetUrl);
    expect(message.html).toContain(`href="${escapeHtml(resetUrl)}"`);
  });

  it("says the link works once, for how long, and signs out every device", () => {
    const { text, html } = buildReset();

    expect(text).toContain("works once, for 1 hour");
    expect(text).toContain("signs you out on every device");
    expect(text).toContain("you can ignore this email");
    expect(html).toContain("works once, for 1 hour");
    expect(buildReset({ expiresInSeconds: 1800 }).text).toContain("30 minutes");
  });

  it("greets without a name when there is none", () => {
    expect(buildReset({ name: "" }).text.startsWith("Hi,\n")).toBe(true);
  });

  it("escapes the name and the link in the HTML part", () => {
    const message = buildReset({
      name: "<b>Eve</b>",
      url: 'http://localhost:3000/x?a="><script>',
    });

    expect(message.html).toContain("Hi &lt;b&gt;Eve&lt;/b&gt;,");
    expect(message.html).not.toContain("<b>");
    expect(message.html).not.toContain("<script>");
  });
});

describe("invitationEmail", () => {
  const input = {
    to: "new@example.test",
    inviterName: "Olive Owner",
    inviterEmail: "olive@example.test",
    organizationName: "Acme Labs",
    roleLabel: "Admin",
    url: "http://localhost:3000/invitations/inv-1",
    appName: "Gatehouse",
    expiresInSeconds: 48 * 60 * 60,
  };

  it("names the organization, the inviter, the role and the address", () => {
    const message = invitationEmail(input);

    expect(message.to).toBe("new@example.test");
    expect(message.subject).toBe("Join Acme Labs on Gatehouse");
    expect(message.text).toContain(
      "Olive Owner (olive@example.test) invited you to join Acme Labs on Gatehouse as Admin.",
    );
    expect(message.text).toContain(input.url);
    expect(message.text).toContain("with new@example.test");
    expect(message.text).toContain("works for 48 hours");
    expect(message.html).toContain(`<a href="${input.url}">`);
  });

  it("keeps the subject on one line", () => {
    const message = invitationEmail({
      ...input,
      organizationName: "Acme\r\nBcc: victim@example.test",
    });

    expect(message.subject).toBe(
      "Join Acme Bcc: victim@example.test on Gatehouse",
    );
    expect(message.subject).not.toMatch(/[\r\n]/);
  });

  it("uses the inviter's email when they have no name", () => {
    const message = invitationEmail({ ...input, inviterName: "  " });

    expect(message.text).toContain(
      "olive@example.test invited you to join Acme Labs",
    );
  });

  it("escapes user-chosen values in the HTML", () => {
    const message = invitationEmail({
      ...input,
      inviterName: '<img src=x onerror="alert(1)">',
      organizationName: "<script>alert(1)</script>",
      url: 'http://localhost:3000/invitations/x"><script>',
    });

    expect(message.html).not.toContain("<script>");
    expect(message.html).not.toContain("<img");
    expect(message.html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(message.html).toContain("x&quot;&gt;&lt;script&gt;");
  });
});

describe("magicLinkEmail", () => {
  const link =
    "http://localhost:3000/api/auth/magic-link/verify?token=abc&callbackURL=%2Fdashboard";

  function buildLink(overrides: Partial<Parameters<typeof magicLinkEmail>[0]>) {
    return magicLinkEmail({
      to: "ada@example.com",
      name: "Ada",
      url: link,
      appName: "Gatehouse",
      expiresInSeconds: 600,
      ...overrides,
    });
  }

  it("addresses the user and carries the link in both parts", () => {
    const message = buildLink({});

    expect(message.to).toBe("ada@example.com");
    expect(message.subject).toBe("Your Gatehouse sign-in link");
    expect(message.text).toContain("Hi Ada,");
    expect(message.text).toContain(link);
    expect(message.html).toContain(link.replaceAll("&", "&amp;"));
  });

  it("says the link works once, for how long, and not to forward it", () => {
    const message = buildLink({});

    expect(message.text).toContain("The link works once, for 10 minutes.");
    expect(message.text).toContain("do not forward it");
    expect(message.html).toContain("The link works once, for 10 minutes.");
  });

  it("greets without a name when there is none", () => {
    expect(buildLink({ name: " " }).text.startsWith("Hi,\n")).toBe(true);
  });

  it("escapes the name and the link in the HTML part", () => {
    const message = buildLink({
      name: "<script>x</script>",
      url: 'http://localhost:3000/x?a="b"',
    });

    expect(message.html).not.toContain("<script>");
    expect(message.html).toContain("&lt;script&gt;");
    expect(message.html).toContain("&quot;b&quot;");
  });
});

describe("magicLinkUnavailableEmail", () => {
  function buildUnavailable(
    overrides: Partial<Parameters<typeof magicLinkUnavailableEmail>[0]>,
  ) {
    return magicLinkUnavailableEmail({
      to: "ada@example.com",
      name: "Ada",
      appName: "Gatehouse",
      signInUrl: "http://localhost:3000/sign-in",
      ...overrides,
    });
  }

  it("says links are off because of two-factor and points to the sign-in page", () => {
    const message = buildUnavailable({});

    expect(message.subject).toBe("Sign in to Gatehouse with your password");
    expect(message.text).toContain("two-factor authentication");
    expect(message.text).toContain("http://localhost:3000/sign-in");
    expect(message.html).toContain('href="http://localhost:3000/sign-in"');
  });

  it("carries no sign-in token", () => {
    const message = buildUnavailable({});

    expect(message.text).not.toContain("token");
    expect(message.html).not.toContain("token");
  });

  it("escapes the name in the HTML part", () => {
    const message = buildUnavailable({ name: "<img src=x>" });

    expect(message.html).not.toContain("<img");
    expect(message.html).toContain("&lt;img src=x&gt;");
  });
});

describe("signInCodeEmail", () => {
  function buildCode(
    overrides: Partial<Parameters<typeof signInCodeEmail>[0]>,
  ) {
    return signInCodeEmail({
      to: "ada@example.com",
      name: "Ada",
      code: "042917",
      appName: "Gatehouse",
      expiresInSeconds: 300,
      ...overrides,
    });
  }

  it("addresses the user and carries the code on a line of its own in both parts", () => {
    const message = buildCode({});

    expect(message.to).toBe("ada@example.com");
    expect(message.subject).toBe("Your Gatehouse sign-in code");
    expect(message.text).toContain("Hi Ada,");
    expect(message.text).toMatch(/^042917$/m);
    expect(message.html).toContain(">042917</p>");
  });

  it("keeps the code out of the subject", () => {
    expect(buildCode({}).subject).not.toContain("042917");
  });

  it("says the code works once, for how long, and not to share it", () => {
    const message = buildCode({});

    expect(message.text).toContain("The code works once, for 5 minutes.");
    expect(message.text).toContain("do not share it");
    expect(message.html).toContain("The code works once, for 5 minutes.");
  });

  it("greets without a name when there is none", () => {
    expect(buildCode({ name: " " }).text.startsWith("Hi,\n")).toBe(true);
  });

  it("escapes the name in the HTML part", () => {
    const message = buildCode({ name: "<script>x</script>" });

    expect(message.html).not.toContain("<script>");
    expect(message.html).toContain("&lt;script&gt;");
  });
});

describe("signInCodeUnavailableEmail", () => {
  function buildUnavailable(
    overrides: Partial<Parameters<typeof signInCodeUnavailableEmail>[0]>,
  ) {
    return signInCodeUnavailableEmail({
      to: "ada@example.com",
      name: "Ada",
      appName: "Gatehouse",
      signInUrl: "http://localhost:3000/sign-in",
      ...overrides,
    });
  }

  it("says codes are off because of two-factor and points to the sign-in page", () => {
    const message = buildUnavailable({});

    expect(message.subject).toBe("Sign in to Gatehouse with your password");
    expect(message.text).toContain("sign-in codes are turned off");
    expect(message.text).toContain("two-factor authentication");
    expect(message.html).toContain('href="http://localhost:3000/sign-in"');
  });

  it("carries no code", () => {
    const message = buildUnavailable({});

    expect(message.text).not.toMatch(/\d{6}/);
    expect(message.html).not.toMatch(/\d{6}/);
  });

  it("escapes the name in the HTML part", () => {
    const message = buildUnavailable({ name: "<img src=x>" });

    expect(message.html).not.toContain("<img");
    expect(message.html).toContain("&lt;img src=x&gt;");
  });
});
