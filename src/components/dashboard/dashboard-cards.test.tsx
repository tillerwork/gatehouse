// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { summarizeSignInMethods } from "@/lib/sign-in-methods";
import { ProfileCard, type ProfileUser } from "./profile-card";
import { SignInMethodsCard } from "./sign-in-methods-card";

afterEach(cleanup);

const ada: ProfileUser = {
  name: "Ada Lovelace",
  email: "ada@example.test",
  image: null,
  emailVerified: true,
};

describe("ProfileCard", () => {
  it("shows the name, email and a verified badge", () => {
    render(<ProfileCard user={ada} />);

    const card = screen.getByRole("region", { name: "Profile" });
    expect(within(card).getByText("Ada Lovelace")).toBeTruthy();
    expect(within(card).getByText("ada@example.test")).toBeTruthy();
    expect(within(card).getByText("Verified")).toBeTruthy();
    expect(within(card).queryByText("Not verified")).toBeNull();
  });

  it("shows initials when there is no avatar", () => {
    render(<ProfileCard user={ada} />);

    expect(screen.getByTestId("avatar-initials").textContent).toBe("AL");
  });

  it("shows the avatar image when there is a safe one", () => {
    const image = "https://avatars.githubusercontent.com/u/1?v=4";
    const { container } = render(<ProfileCard user={{ ...ada, image }} />);

    const img = container.querySelector("img");
    expect(img?.getAttribute("src")).toBe(image);
    expect(img?.getAttribute("width")).toBe("64");
    expect(screen.queryByTestId("avatar-initials")).toBeNull();
  });

  it("falls back to initials for an unsafe avatar URL", () => {
    const { container } = render(
      <ProfileCard user={{ ...ada, image: "javascript:alert(1)" }} />,
    );

    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByTestId("avatar-initials").textContent).toBe("AL");
  });

  it("flags an unverified email", () => {
    render(<ProfileCard user={{ ...ada, emailVerified: false }} />);

    expect(screen.getByText("Not verified")).toBeTruthy();
    expect(screen.queryByText("Verified")).toBeNull();
    expect(screen.getByText(/not verified yet/)).toBeTruthy();
  });

  it.each([[""], ["   "]])("has an empty state for the name %j", (name) => {
    render(<ProfileCard user={{ ...ada, name }} />);

    expect(screen.getByTestId("profile-no-name").textContent).toBe(
      "No name on your profile yet.",
    );
    expect(screen.getByTestId("avatar-initials").textContent).toBe("A");
  });

  it("links to settings", () => {
    render(<ProfileCard user={ada} />);

    expect(
      screen.getByRole("link", { name: "settings" }).getAttribute("href"),
    ).toBe("/settings");
  });
});

describe("SignInMethodsCard", () => {
  it("marks each method linked or not", () => {
    const summary = summarizeSignInMethods(
      [{ providerId: "credential" }, { providerId: "google" }],
      ["github", "google"],
    );
    render(<SignInMethodsCard summary={summary} />);

    const card = screen.getByRole("region", { name: "Sign-in methods" });
    const items = within(card).getAllByRole("listitem");
    expect(
      items.map((item) => [
        item.getAttribute("data-provider"),
        item.textContent,
      ]),
    ).toEqual([
      ["credential", "Email and passwordLinked"],
      ["github", "GitHubNot linked"],
      ["google", "GoogleLinked"],
    ]);
    expect(within(card).getByText("2 of 3 linked.")).toBeTruthy();
  });

  it("has an empty state when nothing is linked", () => {
    render(<SignInMethodsCard summary={summarizeSignInMethods([], [])} />);

    expect(
      screen.getByText("No sign-in methods are linked to this account yet."),
    ).toBeTruthy();
    expect(screen.getByText("Not linked")).toBeTruthy();
  });

  it("links to the sign-in methods settings page", () => {
    render(<SignInMethodsCard summary={summarizeSignInMethods([], [])} />);

    expect(
      screen.getByRole("link", { name: "settings" }).getAttribute("href"),
    ).toBe("/settings/accounts");
  });
});
