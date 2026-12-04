import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import { EPushResult } from "./fcm";

// NOTE: Web Push message encryption (RFC 8291) with the aes128gcm content coding (RFC 8188), as
// one record for one device, on the platform's WebCrypto
const RECORD_SIZE = 4096;
// a VAPID JWT's lifetime; RFC 8292 allows at most 24 hours
const TOKEN_LIFETIME_S = 12 * 3600;
// how long the push service keeps a message for a device that is offline: a day, as a
// notification older than that is stale and the message waits in history anyway
const TTL_S = 86_400;
const REQUEST_TIMEOUT_MS = 10_000;
const encoder = new TextEncoder();

const SVapidKey = z.object({
  kty: z.literal("EC"),
  crv: z.literal("P-256"),
  x: z.string(),
  y: z.string(),
  d: z.string(),
});

async function hkdf(
  salt: Uint8Array<ArrayBuffer>,
  ikm: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
  bytes: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt, info },
    key,
    bytes * 8,
  );

  return new Uint8Array(bits);
}

// publicKey, authSecret: the device's P-256 public key (65 bytes uncompressed) and auth secret
// (16 bytes), base64url; sender: the application server's key pair, salt: 16 bytes, both new for
// every message. Returns the aes128gcm body: header, then the one record
export async function encryptWebPush(
  plaintext: Uint8Array<ArrayBuffer>,
  publicKey: string,
  authSecret: string,
  sender: CryptoKeyPair,
  salt: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  const devicePublic = Buffer.from(publicKey, "base64url");
  const deviceKey = await crypto.subtle.importKey(
    "raw",
    devicePublic,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const senderPublic = new Uint8Array(await crypto.subtle.exportKey("raw", sender.publicKey));
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: deviceKey }, sender.privateKey, 256),
  );
  const ikm = await hkdf(
    Buffer.from(authSecret, "base64url"),
    shared,
    Buffer.concat([encoder.encode("WebPush: info\0"), devicePublic, senderPublic]),
    32,
  );
  const cek = await hkdf(salt, ikm, encoder.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, encoder.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  // 0x02: the delimiter of the last record, with no padding after it
  const record = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce },
    key,
    Buffer.concat([plaintext, Uint8Array.of(2)]),
  );
  const header = Buffer.alloc(5);
  header.writeUInt32BE(RECORD_SIZE, 0);
  header[4] = senderPublic.length;

  return Buffer.concat([salt, header, senderPublic, new Uint8Array(record)]);
}

// The plaintext encrypted for one device with a new key pair and salt
export async function encryptForDevice(
  plaintext: string,
  publicKey: string,
  authSecret: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const sender = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
    "deriveBits",
  ]);
  return encryptWebPush(
    encoder.encode(plaintext),
    publicKey,
    authSecret,
    sender,
    crypto.getRandomValues(new Uint8Array(16)),
  );
}

// NOTE: Web Push delivery (RFC 8030) to a browser's endpoint, with VAPID (RFC 8292): a JWT signed
// with the assistant's P-256 key names the endpoint's origin. The key is kept in one file as a
// private JWK; a new key would invalidate every browser's subscription
export class WebPushClient {
  private constructor(
    private signingKey: CryptoKey,
    public readonly publicKey: string,
    private subject: string,
  ) {}

  // path: the VAPID key file, created with a new key when missing; subject: the JWT's sub, an
  // https URL. Throws when the file is not such a key
  public static async load(path: string, subject: string): Promise<WebPushClient> {
    if (!(await Bun.file(path).exists())) {
      const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
        "sign",
      ]);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, JSON.stringify(await crypto.subtle.exportKey("jwk", pair.privateKey)), {
        mode: 0o600,
      });
    }

    const parsed = SVapidKey.safeParse(await Bun.file(path).json());

    if (!parsed.success) {
      throw new Error("The file is not a VAPID key");
    }

    const { x, y, d } = parsed.data;
    const signingKey = await crypto.subtle.importKey(
      "jwk",
      { kty: "EC", crv: "P-256", x, y, d },
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign"],
    );
    const publicKey = Buffer.concat([
      Uint8Array.of(4),
      Buffer.from(x, "base64url"),
      Buffer.from(y, "base64url"),
    ]).toString("base64url");

    return new WebPushClient(signingKey, publicKey, subject);
  }

  // The aes128gcm body POSTed to the endpoint, following no redirect. Throws on any failure but an
  // endpoint the push service no longer knows (404 or 410)
  public async send(endpoint: string, body: Uint8Array<ArrayBuffer>): Promise<EPushResult> {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: await this.authorization(endpoint),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: String(TTL_S),
        // as Android's HIGH priority: a phone in Doze shows it at once
        Urgency: "high",
      },
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (response.status === 404 || response.status === 410) {
      return EPushResult.Unregistered;
    }

    // NOTE: the answer's text is never kept
    if (!response.ok) {
      throw new Error(`The push service answered HTTP ${response.status}`);
    }

    return EPushResult.Sent;
  }

  private async authorization(endpoint: string): Promise<string> {
    const header = Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })).toString("base64url");
    const claims = Buffer.from(
      JSON.stringify({
        aud: new URL(endpoint).origin,
        exp: Math.floor(Date.now() / 1000) + TOKEN_LIFETIME_S,
        sub: this.subject,
      }),
    ).toString("base64url");
    const signature = await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      this.signingKey,
      encoder.encode(`${header}.${claims}`),
    );

    return `vapid t=${header}.${claims}.${Buffer.from(signature).toString("base64url")}, k=${this.publicKey}`;
  }
}
