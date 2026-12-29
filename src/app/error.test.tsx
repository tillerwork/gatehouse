// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Component, type ReactNode } from "react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";
import ErrorPage from "./error";

type SessionState = { data: { user: { name: string } } | null };
const mocks = vi.hoisted(() => ({
  session: { data: null } as SessionState,
}));
vi.mock("@/lib/auth-client", () => ({
  authClient: { useSession: () => mocks.session },
}));

const SECRET = "query on internal table billing_ledger at db.internal failed";

/** A page that fails to render, the way a broken query would. */
function BrokenPage({ digest }: { digest?: string }): ReactNode {
  throw Object.assign(new Error(SECRET), digest ? { digest } : {});
}

/**
 * Stands in for the error boundary Next.js puts around a route segment:
 * whatever the children throw is handed to `error.tsx` as `error`.
 */
class SegmentErrorBoundary extends Component<
  { children: ReactNode; retry: () => void },
  { error: unknown }
> {
  state = { error: null as unknown };

  static getDerivedStateFromError(error: unknown) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return <ErrorPage error={this.state.error} retry={this.props.retry} />;
    }
    return this.props.children;
  }
}

function renderBrokenPage(digest?: string) {
  const retry = vi.fn();
  render(
    <SegmentErrorBoundary retry={retry}>
      <BrokenPage digest={digest} />
    </SegmentErrorBoundary>,
  );
  return { retry };
}

let consoleError: MockInstance<typeof console.error>;
beforeEach(() => {
  // React reports the caught render error; keep the output quiet.
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  consoleError.mockRestore();
  vi.unstubAllEnvs();
  mocks.session = { data: null };
});

describe("error page", () => {
  it("renders when a page throws, with a short message", () => {
    renderBrokenPage();

    expect(
      screen.getByRole("heading", { level: 1, name: "Something went wrong" }),
    ).toBeTruthy();
    expect(screen.getByRole("alert")).toBeTruthy();
  });

  it("never shows the error message or stack", () => {
    renderBrokenPage();

    const text = document.body.textContent ?? "";
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain("billing_ledger");
    expect(text).not.toContain("at BrokenPage");
  });

  it("logs the error in development only", () => {
    const error = new Error(SECRET);
    const loggedThisError = () =>
      consoleError.mock.calls.filter((call: unknown[]) => call.includes(error))
        .length;

    vi.stubEnv("NODE_ENV", "production");
    render(<ErrorPage error={error} retry={() => {}} />);
    expect(loggedThisError()).toBe(0);
    cleanup();

    vi.stubEnv("NODE_ENV", "development");
    render(<ErrorPage error={error} retry={() => {}} />);
    expect(loggedThisError()).toBe(1);
  });

  it("shows the digest as a reference so support can find the log", () => {
    renderBrokenPage("1234567890");

    expect(screen.getByText("1234567890")).toBeTruthy();
    expect(document.body.textContent).not.toContain(SECRET);
  });

  it("retries when the button is pressed", async () => {
    const { retry } = renderBrokenPage();

    await userEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("links home, and to the dashboard when signed in", () => {
    renderBrokenPage();
    expect(
      screen
        .getByRole("link", { name: "Go to the home page" })
        .getAttribute("href"),
    ).toBe("/");
    expect(screen.queryByRole("link", { name: "Go to your dashboard" })).toBe(
      null,
    );
    cleanup();

    mocks.session = { data: { user: { name: "Ada" } } };
    renderBrokenPage();
    expect(
      screen
        .getByRole("link", { name: "Go to your dashboard" })
        .getAttribute("href"),
    ).toBe("/dashboard");
  });
});
