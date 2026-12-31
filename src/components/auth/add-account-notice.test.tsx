// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AddAccountNotice } from "./add-account-notice";

const search = vi.hoisted(() => ({ current: new URLSearchParams() }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => search.current,
}));

afterEach(() => {
  cleanup();
  search.current = new URLSearchParams();
});

describe("AddAccountNotice", () => {
  it("says the current accounts stay signed in when adding one", () => {
    search.current = new URLSearchParams("addAccount=1");

    render(<AddAccountNotice />);

    expect(screen.getByText(/adding another account/)).toBeTruthy();
  });

  it.each(["", "addAccount=0", "callbackURL=%2Fsettings"])(
    "shows nothing for %j",
    (query) => {
      search.current = new URLSearchParams(query);

      const { container } = render(<AddAccountNotice />);

      expect(container.textContent).toBe("");
    },
  );
});
