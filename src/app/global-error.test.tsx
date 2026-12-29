import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import GlobalError from "./global-error";

vi.mock("@/lib/auth-client", () => ({
  authClient: { useSession: () => ({ data: null }) },
}));

const SECRET = "BETTER_AUTH_SECRET is missing in /srv/app/.env";

describe("global error page", () => {
  it("renders a whole document, since it replaces the root layout", () => {
    const html = renderToStaticMarkup(
      <GlobalError error={new Error(SECRET)} retry={() => {}} />,
    );

    expect(html).toMatch(/^<html lang="en"/);
    expect(html).toContain("<body");
    expect(html).toContain("<title>Something went wrong · Gatehouse</title>");
    expect(html).toContain("Something went wrong");
    expect(html).toContain("Try again");
    expect(html).toContain('href="/"');
  });

  it("never shows the error message", () => {
    const html = renderToStaticMarkup(
      <GlobalError
        error={Object.assign(new Error(SECRET), { digest: "987654321" })}
        retry={() => {}}
      />,
    );

    expect(html).not.toContain(SECRET);
    expect(html).not.toContain(".env");
    expect(html).toContain("987654321");
  });
});
