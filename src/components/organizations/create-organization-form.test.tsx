// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CreateOrganizationForm } from "./create-organization-form";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

// The real client would call the network; tests drive its result instead.
// What Better Auth does with the request is proven in
// `src/lib/auth.organizations.test.ts`.
const create = vi.fn();
vi.mock("@/lib/auth-client", () => ({
  authClient: {
    organization: { create: (...args: unknown[]) => create(...args) },
  },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function setup() {
  const user = userEvent.setup();
  render(<CreateOrganizationForm />);
  return {
    user,
    name: () => screen.getByLabelText<HTMLInputElement>("Name"),
    slug: () => screen.getByLabelText<HTMLInputElement>("Slug"),
    submit: () =>
      user.click(screen.getByRole("button", { name: "Create organization" })),
  };
}

describe("CreateOrganizationForm", () => {
  it("suggests a slug from the name until the slug is edited", async () => {
    const { user, name, slug } = setup();

    await user.type(name(), "Acme Labs");
    expect(slug().value).toBe("acme-labs");

    await user.clear(slug());
    await user.type(slug(), "ACME");
    expect(slug().value).toBe("acme");

    await user.type(name(), " Two");
    expect(slug().value).toBe("acme");
  });

  it("checks the fields before sending and focuses the first error", async () => {
    const { user, slug, submit } = setup();
    await user.type(slug(), "bad slug");

    await submit();

    expect(create).not.toHaveBeenCalled();
    const name = screen.getByLabelText("Name");
    expect(name.getAttribute("aria-invalid")).toBe("true");
    expect(slug().getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(name);
  });

  it("creates the organization and refreshes the page", async () => {
    create.mockResolvedValue({ data: { id: "org-1" }, error: null });
    const { user, name, slug, submit } = setup();
    await user.type(name(), "  Acme Labs ");

    await submit();

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(create).toHaveBeenCalledWith({
      name: "Acme Labs",
      slug: "acme-labs",
    });
    expect(screen.getByRole("status").textContent).toBe(
      "Created Acme Labs. It is now your active organization.",
    );
    expect(name().value).toBe("");
    expect(slug().value).toBe("");
  });

  it("shows a taken slug on the slug field", async () => {
    create.mockResolvedValue({
      data: null,
      error: { status: 400, code: "ORGANIZATION_ALREADY_EXISTS" },
    });
    const { user, name, slug, submit } = setup();
    await user.type(name(), "Acme");

    await submit();

    await waitFor(() =>
      expect(slug().getAttribute("aria-invalid")).toBe("true"),
    );
    expect(screen.getByText(/already taken/)).toBeTruthy();
    expect(document.activeElement).toBe(slug());
    expect(refresh).not.toHaveBeenCalled();
  });

  it("shows other errors at the top of the form", async () => {
    create.mockResolvedValue({
      data: null,
      error: { status: 429, message: "Too many requests" },
    });
    const { user, name, submit } = setup();
    await user.type(name(), "Acme");

    await submit();

    expect((await screen.findByRole("alert")).textContent).toMatch(/Too many/);
  });

  it("shows a generic error when the request throws", async () => {
    create.mockRejectedValue(new TypeError("Failed to fetch"));
    const { user, name, submit } = setup();
    await user.type(name(), "Acme");

    await submit();

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        "Something went wrong. Please try again.",
      ),
    );
    expect(
      screen
        .getByRole("button", { name: "Create organization" })
        .hasAttribute("disabled"),
    ).toBe(false);
  });
});
