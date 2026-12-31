// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type AdminUserRow, AdminUserList } from "./admin-user-list";

// The list only renders here; the actions are proven in
// `src/app/admin/actions.test.ts`.
vi.mock("@/app/admin/actions", () => ({
  banUser: vi.fn(),
  unbanUser: vi.fn(),
}));

afterEach(() => {
  cleanup();
});

const rows: AdminUserRow[] = [
  {
    id: "u/1",
    name: "Grace Hopper",
    email: "grace@example.test",
    role: null,
    createdAt: "2026-12-01T10:00:00.000Z",
    isYou: false,
    ban: { status: "active" },
  },
  {
    id: "u-2",
    name: "",
    email: "nameless@example.test",
    role: "admin",
    createdAt: "2026-12-02T10:00:00.000Z",
    isYou: true,
    ban: { status: "active" },
  },
];

describe("AdminUserList", () => {
  it("links every user to their sessions page", () => {
    render(<AdminUserList rows={rows} />);

    const [grace, you] = screen.getAllByRole("listitem");
    expect(
      within(grace)
        .getByRole("link", { name: "Sessions of Grace Hopper" })
        .getAttribute("href"),
    ).toBe("/admin/users/u%2F1");
    expect(
      within(you)
        .getByRole("link", { name: "Sessions of nameless@example.test" })
        .getAttribute("href"),
    ).toBe("/admin/users/u-2");
  });
});
