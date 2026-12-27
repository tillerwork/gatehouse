import type { MemoryMailer } from "@/lib/mail/memory";
import type { Mailer, MailProvider } from "@/lib/mail/types";

/**
 * Test-only: `GET /api/test/mail?to=<email>` returns the latest email the
 * app "sent" to that address, so the end-to-end tests (`e2e/`) can open the
 * verification link without a real inbox.
 *
 * Mail bodies hold one-time sign-in links, so this must never answer in a
 * real deployment. It only works when both are true:
 * - `E2E_TEST_ENDPOINTS=true`, which only the Playwright config sets, and
 * - `MAIL_PROVIDER=memory`, so the app's mailer really is the in-memory one
 *   and no real email is involved.
 * Otherwise it answers 404, the same as a route that does not exist.
 */
export const TEST_MAIL_ENDPOINT_PATH = "/api/test/mail";

export type TestEndpointSettings = {
  E2E_TEST_ENDPOINTS: boolean;
  MAIL_PROVIDER: MailProvider;
};

/** Whether the test-only endpoints may answer with these settings. */
export function testEndpointsEnabled(settings: TestEndpointSettings): boolean {
  return (
    settings.E2E_TEST_ENDPOINTS === true && settings.MAIL_PROVIDER === "memory"
  );
}

function isMemoryMailer(mailer: Mailer): mailer is MemoryMailer {
  return typeof (mailer as Partial<MemoryMailer>).latest === "function";
}

const noStore = { "Cache-Control": "no-store" };

function notFound(): Response {
  return new Response("Not Found", { status: 404, headers: noStore });
}

/**
 * Answers a request to `TEST_MAIL_ENDPOINT_PATH`: 404 unless `enabled` and
 * the mailer captures mail, 400 without `?to=`, 404 when nothing was sent to
 * that address, otherwise 200 with the latest message as JSON.
 */
export function handleTestMailRequest(
  request: Request,
  { enabled, mailer }: { enabled: boolean; mailer: Mailer },
): Response {
  if (!enabled || !isMemoryMailer(mailer)) return notFound();

  const to = new URL(request.url).searchParams.get("to")?.trim();
  if (!to) {
    return Response.json(
      { error: "the to query parameter is required" },
      { status: 400, headers: noStore },
    );
  }

  const message = mailer.latest(to);
  if (!message) {
    return Response.json(
      { error: "no email sent to this address" },
      { status: 404, headers: noStore },
    );
  }

  return Response.json(
    {
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html ?? null,
    },
    { headers: noStore },
  );
}
