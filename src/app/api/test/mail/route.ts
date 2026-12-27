import { connection } from "next/server";
import { env } from "@/lib/env";
import { mailer } from "@/lib/mail";
import {
  handleTestMailRequest,
  testEndpointsEnabled,
} from "@/lib/test-mail-endpoint";

/**
 * Test-only: the latest captured email for `?to=<email>`, for the
 * end-to-end tests. Answers 404 unless `E2E_TEST_ENDPOINTS=true` and
 * `MAIL_PROVIDER=memory` (see `test-mail-endpoint.ts`).
 */
export async function GET(request: Request) {
  // Never prerender this at build time: whether it answers depends on the
  // environment the server runs with, not the one it was built with.
  await connection();
  return handleTestMailRequest(request, {
    enabled: testEndpointsEnabled(env),
    mailer,
  });
}
