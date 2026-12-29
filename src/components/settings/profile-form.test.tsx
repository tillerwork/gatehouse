// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProfileForm } from "./profile-form";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

// The real client would call the network; tests drive its result instead.
// What the server does with the request is proven in
// `src/lib/auth.profile.test.ts`.
const updateUser = vi.fn();
vi.mock("@/lib/auth-client", () => ({
  authClient: { updateUser: (...args: unknown[]) => updateUser(...args) },
}));

const EMAIL = "ada@example.test";
const IMAGE = "https://avatars.example.test/ada.png";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function setup(name = "Ada Lovelace", image: string | null = IMAGE) {
  const user = userEvent.setup();
  render(<ProfileForm email={EMAIL} name={name} image={image} />);
  return {
    user,
    name: () => screen.getByLabelText<HTMLInputElement>("Name"),
    image: () =>
      screen.getByLabelText<HTMLInputElement>("Avatar image URL (optional)"),
    save: () => screen.getByRole("button", { name: "Save profile" }),
    status: () => screen.getByRole("status"),
  };
}

describe("ProfileForm", () => {
  it("starts with the saved name and avatar", () => {
    const { name, image } = setup();

    expect(
      screen.getByRole("heading", { name: "Name and avatar" }),
    ).toBeTruthy();
    expect(name().value).toBe("Ada Lovelace");
    expect(image().value).toBe(IMAGE);
  });

  it("saves the trimmed values, says so and refreshes the server pages", async () => {
    updateUser.mockResolvedValue({ data: { status: true }, error: null });
    const { user, name, image, save, status } = setup();

    await user.clear(name());
    await user.type(name(), "  Ada King ");
    await user.clear(image());
    await user.type(image(), " https://images.example.test/king.png ");
    await user.click(save());

    expect(updateUser).toHaveBeenCalledWith({
      name: "Ada King",
      image: "https://images.example.test/king.png",
    });
    expect(status().textContent).toBe("Profile saved.");
    expect(name().value).toBe("Ada King");
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("removes the avatar when the link is cleared", async () => {
    updateUser.mockResolvedValue({ data: { status: true }, error: null });
    const { user, image, save } = setup();

    await user.clear(image());
    await user.click(save());

    expect(updateUser).toHaveBeenCalledWith({
      name: "Ada Lovelace",
      image: null,
    });
  });

  it("previews the avatar, falling back to initials without one", async () => {
    const { user, image } = setup();
    expect(document.querySelector("img")?.getAttribute("src")).toBe(IMAGE);

    await user.clear(image());

    expect(document.querySelector("img")).toBeNull();
    expect(screen.getByTestId("avatar-initials").textContent).toBe("AL");
  });

  it("refuses an empty name without calling the server", async () => {
    const { user, name, save } = setup();

    await user.clear(name());
    await user.click(save());

    expect(updateUser).not.toHaveBeenCalled();
    expect(name().getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("Enter your name.")).toBeTruthy();
    expect(document.activeElement).toBe(name());
  });

  it("refuses an overlong name without calling the server", async () => {
    const { user, name, save } = setup();

    await user.clear(name());
    await user.type(name(), "a".repeat(81));
    await user.click(save());

    expect(updateUser).not.toHaveBeenCalled();
    expect(screen.getByText("Use at most 80 characters.")).toBeTruthy();
  });

  it("refuses a non-https avatar link without calling the server", async () => {
    const { user, image, save } = setup();

    await user.clear(image());
    await user.type(image(), "http://images.example.test/ada.png");
    await user.click(save());

    expect(updateUser).not.toHaveBeenCalled();
    expect(image().getAttribute("aria-invalid")).toBe("true");
    expect(
      screen.getByText("Use a link that starts with https://."),
    ).toBeTruthy();
    expect(document.activeElement).toBe(image());
  });

  it("shows a server error inline and keeps the values", async () => {
    updateUser.mockResolvedValue({
      data: null,
      error: {
        status: 400,
        code: "INVALID_PROFILE_NAME",
        message: "Enter your name.",
      },
    });
    const { user, name, save, status } = setup();

    await user.type(name(), " Jr");
    await user.click(save());

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Enter your name.",
    );
    expect(name().value).toBe("Ada Lovelace Jr");
    expect(status().textContent).toBe("");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("shows a generic error when the request fails", async () => {
    updateUser.mockRejectedValue(new Error("offline"));
    const { user, save } = setup();

    await user.click(save());

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Something went wrong.",
    );
  });

  it("clears the saved message once a field changes again", async () => {
    updateUser.mockResolvedValue({ data: { status: true }, error: null });
    const { user, name, save, status } = setup();
    await user.click(save());
    expect(status().textContent).toBe("Profile saved.");

    await user.type(name(), "!");

    expect(status().textContent).toBe("");
  });
});
