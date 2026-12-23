import { describe, expect, it } from "vitest";
import { createMemoryMailer } from "./memory";

describe("createMemoryMailer", () => {
  it("starts empty", () => {
    const mailer = createMemoryMailer();
    expect(mailer.messages).toEqual([]);
    expect(mailer.latest()).toBeUndefined();
  });

  it("captures sent messages in order", async () => {
    const mailer = createMemoryMailer();
    await mailer.send({ to: "a@example.com", subject: "One", text: "1" });
    await mailer.send({
      to: "b@example.com",
      subject: "Two",
      text: "2",
      html: "<p>2</p>",
    });

    expect(mailer.messages).toEqual([
      { to: "a@example.com", subject: "One", text: "1" },
      { to: "b@example.com", subject: "Two", text: "2", html: "<p>2</p>" },
    ]);
  });

  it("finds the latest message, optionally for one recipient", async () => {
    const mailer = createMemoryMailer();
    await mailer.send({ to: "a@example.com", subject: "First", text: "" });
    await mailer.send({ to: "b@example.com", subject: "Second", text: "" });
    await mailer.send({ to: "a@example.com", subject: "Third", text: "" });

    expect(mailer.latest()?.subject).toBe("Third");
    expect(mailer.latest("b@example.com")?.subject).toBe("Second");
    expect(mailer.latest("c@example.com")).toBeUndefined();
  });

  it("stores a copy, so later changes to the input do not leak in", async () => {
    const mailer = createMemoryMailer();
    const message = { to: "a@example.com", subject: "Hi", text: "x" };
    await mailer.send(message);
    message.subject = "Changed";

    expect(mailer.messages[0].subject).toBe("Hi");
  });

  it("clears captured messages", async () => {
    const mailer = createMemoryMailer();
    await mailer.send({ to: "a@example.com", subject: "Hi", text: "x" });
    mailer.clear();

    expect(mailer.messages).toEqual([]);
  });

  it("keeps separate instances separate", async () => {
    const one = createMemoryMailer();
    const two = createMemoryMailer();
    await one.send({ to: "a@example.com", subject: "Hi", text: "x" });

    expect(two.messages).toEqual([]);
  });
});
