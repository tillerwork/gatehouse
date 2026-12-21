import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/lib/auth";

// Every Better Auth endpoint (sign-in, callbacks, session, ...) is served
// under /api/auth by this one catch-all handler.
export const { GET, POST } = toNextJsHandler(auth);
