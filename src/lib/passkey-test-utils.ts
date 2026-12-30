import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  sign,
  type KeyObject,
} from "node:crypto";

/**
 * Test-only. Never import this from app code.
 *
 * A software WebAuthn authenticator: it answers the registration and
 * authentication options Better Auth hands out the way a browser plus Touch
 * ID or a security key would, with a real P-256 key pair, so the server's
 * checks (challenge, origin, relying party, flags, signature) run for real.
 * It only speaks the parts of WebAuthn Better Auth uses: `none`
 * attestation and ES256 keys.
 */

/** The flags byte of authenticator data (WebAuthn §6.1). */
const FLAG_USER_PRESENT = 0x01;
const FLAG_USER_VERIFIED = 0x04;
const FLAG_BACKUP_ELIGIBLE = 0x08;
const FLAG_BACKED_UP = 0x10;
const FLAG_ATTESTED_CREDENTIAL = 0x40;

/** COSE identifiers for an EC2 P-256 key used with ES256 (RFC 9053). */
const COSE_KTY_EC2 = 2;
const COSE_ALG_ES256 = -7;
const COSE_CRV_P256 = 1;

/** The AAGUID this authenticator reports (a made-up model id). */
export const TEST_AAGUID = "6d44ba9b-f6ec-2e49-b930-0c8fe920cb73";

type CborValue = number | string | Uint8Array | CborMap;
type CborMap = Map<number | string, CborValue>;

function cborHead(major: number, length: number): Buffer {
  if (length < 24) return Buffer.from([(major << 5) | length]);
  if (length < 0x100) return Buffer.from([(major << 5) | 24, length]);
  if (length < 0x10000) {
    const head = Buffer.alloc(3);
    head[0] = (major << 5) | 25;
    head.writeUInt16BE(length, 1);
    return head;
  }
  const head = Buffer.alloc(5);
  head[0] = (major << 5) | 26;
  head.writeUInt32BE(length, 1);
  return head;
}

/** A minimal CBOR encoder: integers, text, bytes and maps are all we need. */
function cbor(value: CborValue): Buffer {
  if (typeof value === "number") {
    return value >= 0 ? cborHead(0, value) : cborHead(1, -1 - value);
  }
  if (typeof value === "string") {
    const bytes = Buffer.from(value, "utf8");
    return Buffer.concat([cborHead(3, bytes.length), bytes]);
  }
  if (value instanceof Uint8Array) {
    return Buffer.concat([cborHead(2, value.length), Buffer.from(value)]);
  }
  const parts = [cborHead(5, value.size)];
  for (const [key, item] of value) parts.push(cbor(key), cbor(item));
  return Buffer.concat(parts);
}

function base64url(bytes: Uint8Array | string): string {
  return Buffer.from(bytes).toString("base64url");
}

function sha256(data: Uint8Array | string): Buffer {
  return createHash("sha256").update(data).digest();
}

function counterBytes(counter: number): Buffer {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(counter, 0);
  return bytes;
}

function aaguidBytes(aaguid: string): Buffer {
  return Buffer.from(aaguid.replaceAll("-", ""), "hex");
}

/** The parts of Better Auth's registration options the authenticator reads. */
export type RegistrationOptions = {
  challenge: string;
  rp: { id?: string; name: string };
};

/** The parts of Better Auth's authentication options the authenticator reads. */
export type AuthenticationOptions = {
  challenge: string;
  rpId?: string;
};

/** How to answer: what a misbehaving browser or phishing page would change. */
export type CeremonyOverrides = {
  /** The origin the "browser" reports; defaults to the authenticator's. */
  origin?: string;
  /** The relying party ID the authenticator signs for; defaults to the options'. */
  rpId?: string;
  /** Leave the "user verified" flag off (no fingerprint, face or PIN). */
  skipUserVerification?: boolean;
  /** Sign with this key instead of the credential's own. */
  signWith?: KeyObject;
};

/** A credential the authenticator made, with what tests need to look at it. */
export type TestCredential = {
  /** The credential id, base64url, as Better Auth stores it. */
  id: string;
  privateKey: KeyObject;
  counter: number;
};

export type TestAuthenticator = ReturnType<typeof createTestAuthenticator>;

/**
 * A new authenticator for `origin` (the page the "browser" is on, such as
 * `http://localhost:3000`). It keeps the credentials it makes, so
 * `authenticate` can answer with one later.
 */
export function createTestAuthenticator(origin: string) {
  const credentials: TestCredential[] = [];

  function clientData(
    type: "webauthn.create" | "webauthn.get",
    challenge: string,
    overrides: CeremonyOverrides,
  ): Buffer {
    return Buffer.from(
      JSON.stringify({
        type,
        challenge,
        origin: overrides.origin ?? origin,
        crossOrigin: false,
      }),
      "utf8",
    );
  }

  function flags(overrides: CeremonyOverrides, extra: number): number {
    let value = FLAG_USER_PRESENT | FLAG_BACKUP_ELIGIBLE | FLAG_BACKED_UP;
    if (!overrides.skipUserVerification) value |= FLAG_USER_VERIFIED;
    return value | extra;
  }

  return {
    credentials,

    /**
     * Makes a new key pair and answers registration `options` the way
     * `navigator.credentials.create()` would, as the JSON Better Auth's
     * client sends to `/passkey/verify-registration`.
     */
    register(options: RegistrationOptions, overrides: CeremonyOverrides = {}) {
      const { privateKey, publicKey } = generateKeyPairSync("ec", {
        namedCurve: "P-256",
      });
      const jwk = publicKey.export({ format: "jwk" });
      const coseKey: CborMap = new Map<number, CborValue>([
        [1, COSE_KTY_EC2],
        [3, COSE_ALG_ES256],
        [-1, COSE_CRV_P256],
        [-2, Buffer.from(String(jwk.x), "base64url")],
        [-3, Buffer.from(String(jwk.y), "base64url")],
      ]);
      const credentialId = randomBytes(16);
      const rpId = overrides.rpId ?? options.rp.id ?? new URL(origin).hostname;
      const idLength = Buffer.alloc(2);
      idLength.writeUInt16BE(credentialId.length, 0);

      const authData = Buffer.concat([
        sha256(rpId),
        Buffer.from([flags(overrides, FLAG_ATTESTED_CREDENTIAL)]),
        counterBytes(0),
        aaguidBytes(TEST_AAGUID),
        idLength,
        credentialId,
        cbor(coseKey),
      ]);
      const attestationObject = cbor(
        new Map<string, CborValue>([
          ["fmt", "none"],
          ["attStmt", new Map()],
          ["authData", authData],
        ]),
      );

      const credential: TestCredential = {
        id: base64url(credentialId),
        privateKey,
        counter: 0,
      };
      credentials.push(credential);

      return {
        id: credential.id,
        rawId: credential.id,
        type: "public-key",
        authenticatorAttachment: "platform",
        response: {
          clientDataJSON: base64url(
            clientData("webauthn.create", options.challenge, overrides),
          ),
          attestationObject: base64url(attestationObject),
          transports: ["internal", "hybrid"],
        },
      };
    },

    /**
     * Answers authentication `options` with `credential` (the last one made
     * by default) the way `navigator.credentials.get()` would, as the JSON
     * Better Auth's client sends to `/passkey/verify-authentication`.
     */
    authenticate(
      options: AuthenticationOptions,
      overrides: CeremonyOverrides = {},
      credential: TestCredential | undefined = credentials.at(-1),
    ) {
      if (!credential) throw new Error("register a credential first");
      credential.counter += 1;
      const rpId = overrides.rpId ?? options.rpId ?? new URL(origin).hostname;
      const authenticatorData = Buffer.concat([
        sha256(rpId),
        Buffer.from([flags(overrides, 0)]),
        counterBytes(credential.counter),
      ]);
      const clientDataJSON = clientData(
        "webauthn.get",
        options.challenge,
        overrides,
      );
      // ES256: ECDSA with SHA-256 over authData + hash(clientData), DER-encoded.
      const signature = sign(
        "sha256",
        Buffer.concat([authenticatorData, sha256(clientDataJSON)]),
        overrides.signWith ?? credential.privateKey,
      );

      return {
        id: credential.id,
        rawId: credential.id,
        type: "public-key",
        authenticatorAttachment: "platform",
        response: {
          clientDataJSON: base64url(clientDataJSON),
          authenticatorData: base64url(authenticatorData),
          signature: base64url(signature),
        },
      };
    },
  };
}

/** A P-256 private key no credential belongs to, for forged signatures. */
export function strangerKey(): KeyObject {
  return generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey;
}
