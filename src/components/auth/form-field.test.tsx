// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { FormError, SubmitButton, submitButtonClass } from "./form-field";

afterEach(cleanup);

describe("FormError", () => {
  it("keeps an empty live region in the page before any error", () => {
    render(<FormError message={null} />);
    const alert = screen.getByRole("alert");
    expect(alert.getAttribute("aria-live")).toBe("assertive");
    expect(alert.textContent).toBe("");
  });

  it("leaves focus alone unless asked to move it", () => {
    render(<FormError message="Something went wrong." />);
    const message = screen.getByText("Something went wrong.");
    expect(message.hasAttribute("tabindex")).toBe(false);
    expect(document.activeElement).toBe(document.body);
  });

  it("with focusOnShow, focuses each new message", () => {
    const { rerender } = render(<FormError message={null} focusOnShow />);
    expect(document.activeElement).toBe(document.body);

    rerender(<FormError message="First problem." focusOnShow />);
    expect(document.activeElement).toBe(screen.getByText("First problem."));

    rerender(<FormError message="Second problem." focusOnShow />);
    expect(document.activeElement).toBe(screen.getByText("Second problem."));
  });
});

describe("SubmitButton", () => {
  it("is a plain submit button when idle", () => {
    render(
      <SubmitButton pending={false} pendingLabel="Saving…">
        Save
      </SubmitButton>,
    );
    const button = screen.getByRole("button", { name: "Save" });
    expect(button.getAttribute("type")).toBe("submit");
    expect(button).toHaveProperty("disabled", false);
    expect(button.hasAttribute("aria-busy")).toBe(false);
    expect(button.className).toBe(submitButtonClass);
  });

  it("is disabled, busy and relabelled while pending", () => {
    render(
      <SubmitButton pending pendingLabel="Saving…" className="custom">
        Save
      </SubmitButton>,
    );
    const button = screen.getByRole("button", { name: "Saving…" });
    expect(button).toHaveProperty("disabled", true);
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(button.className).toBe("custom");
  });
});
