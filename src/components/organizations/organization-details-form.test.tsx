// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SLUG_CHANGE_WARNING } from "@/lib/organization-details";
import { OrganizationDetailsForm } from "./organization-details-form";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

// The real client would call the network; tests drive its result instead.
// What the server does with the request is proven in
// `src/lib/auth.organization-details.test.ts`.
const updateOrganization = vi.fn();
vi.mock("@/lib/auth-client", () => ({
  authClient: {
    organization: {
      update: (...args: unknown[]) => updateOrganization(...args),
    },
  },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function setup() {
  const user = userEvent.setup();
  render(
    <OrganizationDetailsForm
      organizationId="org-1"
      name="Acme Labs"
      slug="acme-labs"
    />,
  );
  return {
    user,
    name: () => screen.getByLabelText("Name") as HTMLInputElement,
    slug: () => screen.getByLabelText("Slug") as HTMLInputElement,
    save: () =>
      screen.getByRole("button", {
        name: /save details|saving/i,
      }) as HTMLButtonElement,
  };
}

describe("OrganizationDetailsForm", () => {
  it("starts with the saved name and slug", () => {
    const { name, slug } = setup();

    expect(
      screen.getByRole("heading", { name: "Organization details" }),
    ).toBeTruthy();
    expect(name().value).toBe("Acme Labs");
    expect(slug().value).toBe("acme-labs");
    expect(slug().getAttribute("autocomplete")).toBe("off");
  });

  it("warns that old links stop working only while the slug changes", async () => {
    const { user, slug } = setup();
    expect(screen.queryByText(new RegExp(SLUG_CHANGE_WARNING))).toBeNull();

    await user.clear(slug());
    await user.type(slug(), "acme-research");

    const hint = screen.getByText(new RegExp(SLUG_CHANGE_WARNING));
    expect(slug().getAttribute("aria-describedby")).toContain(hint.id);

    await user.clear(slug());
    await user.type(slug(), "acme-labs");
    expect(screen.queryByText(new RegExp(SLUG_CHANGE_WARNING))).toBeNull();
  });

  it("sends only what changed and refreshes the page", async () => {
    updateOrganization.mockResolvedValue({ data: {}, error: null });
    const { user, name, save } = setup();

    await user.clear(name());
    await user.type(name(), "  Acme Research ");
    await user.click(save());

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(updateOrganization).toHaveBeenCalledWith({
      organizationId: "org-1",
      data: { name: "Acme Research" },
    });
    expect(screen.getByRole("status").textContent).toBe("Saved.");
  });

  it("sends a new slug in lower case", async () => {
    updateOrganization.mockResolvedValue({ data: {}, error: null });
    const { user, slug, save } = setup();

    await user.clear(slug());
    await user.type(slug(), "Acme-Research");
    await user.click(save());

    await waitFor(() => expect(updateOrganization).toHaveBeenCalled());
    expect(updateOrganization).toHaveBeenCalledWith({
      organizationId: "org-1",
      data: { slug: "acme-research" },
    });
  });

  it("sends nothing when nothing changed", async () => {
    const { user, save } = setup();

    await user.click(save());

    expect(updateOrganization).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toBe("Nothing to save.");
  });

  it("checks the rules before sending", async () => {
    const { user, name, slug, save } = setup();

    await user.clear(name());
    await user.clear(slug());
    await user.type(slug(), "not valid");
    await user.click(save());

    expect(updateOrganization).not.toHaveBeenCalled();
    expect(name().getAttribute("aria-invalid")).toBe("true");
    expect(slug().getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(name());
  });

  it("shows a taken slug on the slug field and focuses it", async () => {
    updateOrganization.mockResolvedValue({
      data: null,
      error: { status: 400, code: "ORGANIZATION_SLUG_ALREADY_TAKEN" },
    });
    const { user, slug, save } = setup();

    await user.clear(slug());
    await user.type(slug(), "taken");
    await user.click(save());

    expect(await screen.findByText(/already taken/i)).toBeTruthy();
    expect(slug().getAttribute("aria-invalid")).toBe("true");
    await waitFor(() => expect(document.activeElement).toBe(slug()));
    expect(refresh).not.toHaveBeenCalled();
  });

  it("explains a refusal from the server", async () => {
    updateOrganization.mockResolvedValue({
      data: null,
      error: {
        status: 403,
        code: "YOU_ARE_NOT_ALLOWED_TO_UPDATE_THIS_ORGANIZATION",
      },
    });
    const { user, name, save } = setup();

    await user.type(name(), " Two");
    await user.click(save());

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Only owners and admins",
    );
    expect(refresh).not.toHaveBeenCalled();
  });

  it("shows a general error when the request fails", async () => {
    updateOrganization.mockRejectedValue(new Error("offline"));
    const { user, name, save } = setup();

    await user.type(name(), " Two");
    await user.click(save());

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Something went wrong",
    );
    expect(save().disabled).toBe(false);
  });

  it("disables the form while saving", async () => {
    let finish: (value: unknown) => void = () => {};
    updateOrganization.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const { user, name, save } = setup();

    await user.type(name(), " Two");
    await user.click(save());

    expect(save().disabled).toBe(true);
    expect(save().getAttribute("aria-busy")).toBe("true");
    expect(name().disabled).toBe(true);
    finish({ data: {}, error: null });
    await waitFor(() => expect(save().disabled).toBe(false));
  });
});
