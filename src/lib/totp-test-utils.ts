import { createHmac } from "node:crypto";

/**
 * Test-only. Never import this from app code.
 *
 * Computes TOTP codes the way an authenticator app does (RFC 6238: HMAC-SHA1,
 * 30-second steps, 6 digits), from the base32 secret in the `otpauth://` URI
 * that `/two-factor/enable` returns. Written independently of Better Auth,
 * so tests check its codes against the standard rather than against itself.
 */

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const PERIOD_SECONDS = 30;
const DIGITS = 6;

/** Decodes RFC 4648 base32 (upper case, padding optional). */
export function decodeBase32(input: string): Buffer {
  const clean = input.replace(/=+$/, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of clean) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index === -1) throw new Error(`Not base32: ${char}`);
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((value >>> bits) & 0xff);
    }
  }
  return Buffer.from(bytes);
}

/** The HOTP code for one counter value (RFC 4226). */
export function hotpCode(secret: Buffer, counter: number): string {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac("sha1", secret).update(message).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(binary % 10 ** DIGITS).padStart(DIGITS, "0");
}

/** The secret from an `otpauth://totp/...?secret=<base32>` URI. */
export function secretFromTotpURI(uri: string): Buffer {
  const secret = new URL(uri).searchParams.get("secret");
  if (!secret) throw new Error("No secret in the TOTP URI");
  return decodeBase32(secret);
}

/** The time step `time` (ms since the epoch) falls in. */
function counterAt(time: number): number {
  return Math.floor(time / 1000 / PERIOD_SECONDS);
}

/** The code an authenticator app shows at `time` (default: now). */
export function totpCode(secret: Buffer, time: number = Date.now()): string {
  return hotpCode(secret, counterAt(time));
}

/**
 * A 6-digit code that is wrong at `time`: it matches none of the codes for
 * the current, previous and next step (servers accept one step of drift).
 */
export function wrongTotpCode(
  secret: Buffer,
  time: number = Date.now(),
): string {
  const counter = counterAt(time);
  const valid = new Set(
    [counter - 1, counter, counter + 1].map((c) => hotpCode(secret, c)),
  );
  let candidate = Number(totpCode(secret, time));
  let code: string;
  do {
    candidate = (candidate + 1) % 10 ** DIGITS;
    code = String(candidate).padStart(DIGITS, "0");
  } while (valid.has(code));
  return code;
}
