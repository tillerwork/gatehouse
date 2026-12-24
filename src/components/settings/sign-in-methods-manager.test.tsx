// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  LAST_SIGN_IN_METHOD_MESSAGE,
  manageSignInMethods,
} from "@/lib/sign-in-methods";

const searchParams = vi.hoisted(() => ({ current: new URLSearchParams() }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => searchParams.current,
}));

// No real OAuth: linking only has to ask Better Auth's client for the flow.
const linkSocial = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth-client", () => ({ authClient: { linkSocial } }));

const unlinkSignInMethod = vi.hoisted(() => vi.fn());
vi.mock("@/app/settings/accounts/actions", () => ({ unlinkSignInMethod }));

const { ACCOUNTS_SETTINGS_PATH, SignInMethodsManager } =
  await import("./sign-in-methods-manager");

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  searchParams.current = new URLSearchParams();
});

function renderFor(linked: string[]) {
  const { methods } = manageSignInMethods(
    linked.map((providerId) => ({ providerId })),
    ["github", "google"],
  );
  return render(<SignInMethodsManager methods={methods} />);
}

function row(providerId: string) {
  const item = document.querySelector(`[data-provider="${providerId}"]`);
  if (!(item instanceof HTMLElement)) throw new Error(`no ${providerId} row`);
  return within(item);
}

describe("SignInMethodsManager", () => {
  it("shows each provider's linking state and the matching action", () => {
    renderFor(["credential", "github"]);

    expect(row("credential").getByText("Linked")).toBeTruthy();
    expect(row("credential").queryByRole("button")).toBeNull();
    expect(row("github").getByText("Linked")).toBeTruthy();
    expect(row("github").getByRole("button").textContent).toBe("Unlink GitHub");
    expect(row("google").getByText("Not linked")).toBeTruthy();
    expect(row("google").getByRole("button").textContent).toBe("Link Google");
  });

  it("disables Unlink on the last method and says why", () => {
    renderFor(["github"]);

    const unlink = row("github").getByRole("button", {
      name: "Unlink GitHub",
    }) as HTMLButtonElement;
    expect(unlink.disabled).toBe(true);
    expect(unlink.getAttribute("aria-describedby")).toBe("last-sign-in-method");
    expect(document.getElementById("last-sign-in-method")?.textContent).toBe(
      LAST_SIGN_IN_METHOD_MESSAGE,
    );
    fireEvent.click(unlink);
    expect(unlinkSignInMethod).not.toHaveBeenCalled();
  });

  it("does not show the last-method note while more than one is linked", () => {
    renderFor(["credential", "github"]);

    expect(screen.queryByText(LAST_SIGN_IN_METHOD_MESSAGE)).toBeNull();
  });

  it("links through Better Auth and comes back to this page", async () => {
    linkSocial.mockResolvedValue({ data: { url: "x" }, error: null });
    renderFor(["credential"]);

    fireEvent.click(row("google").getByRole("button", { name: "Link Google" }));

    expect(linkSocial).toHaveBeenCalledWith({
      provider: "google",
      callbackURL: ACCOUNTS_SETTINGS_PATH,
      errorCallbackURL: ACCOUNTS_SETTINGS_PATH,
    });
    expect(ACCOUNTS_SETTINGS_PATH).toBe("/settings/accounts");
    await waitFor(() =>
      expect(row("google").getByRole("button").textContent).toBe(
        "Redirecting to Google…",
      ),
    );
  });

  it("shows an error when linking can't start", async () => {
    linkSocial.mockResolvedValue({
      data: null,
      error: { status: 400, message: "Provider not found" },
    });
    renderFor(["credential"]);

    fireEvent.click(row("github").getByRole("button", { name: "Link GitHub" }));

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe("Provider not found"),
    );
    expect(
      (row("github").getByRole("button") as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it("unlinks through the server action", async () => {
    unlinkSignInMethod.mockResolvedValue({ ok: true });
    renderFor(["credential", "github"]);

    fireEvent.click(
      row("github").getByRole("button", { name: "Unlink GitHub" }),
    );

    await waitFor(() =>
      expect(unlinkSignInMethod).toHaveBeenCalledWith("github"),
    );
    await waitFor(() =>
      expect(row("github").getByRole("button").textContent).toBe(
        "Unlink GitHub",
      ),
    );
    expect(screen.getByRole("alert").textContent).toBe("");
  });

  it("shows the server's refusal", async () => {
    unlinkSignInMethod.mockResolvedValue({
      ok: false,
      error: LAST_SIGN_IN_METHOD_MESSAGE,
    });
    renderFor(["credential", "github"]);

    fireEvent.click(
      row("github").getByRole("button", { name: "Unlink GitHub" }),
    );

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        LAST_SIGN_IN_METHOD_MESSAGE,
      ),
    );
  });

  it("explains a failed link from the error code in the URL", () => {
    searchParams.current = new URLSearchParams(
      "error=account_already_linked_to_different_user",
    );
    renderFor(["credential"]);

    expect(screen.getByRole("alert").textContent).toBe(
      "That account is already linked to another user.",
    );
  });
});
