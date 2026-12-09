import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";

/** Key derived from AUTH_SECRET, so no extra env var is needed to store tokens encrypted at rest. */
function key(purpose: string) {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET is not set");
  return createHash("sha256").update(`${purpose}:${secret}`).digest();
}

export function encrypt(plain: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key("token-encryption"), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), enc.toString("base64url")].join(".");
}

export function decrypt(payload: string) {
  const [v, iv, tag, enc] = payload.split(".");
  if (v !== "v1" || !iv || !tag || !enc) throw new Error("Unrecognised encrypted value");
  const d = createDecipheriv("aes-256-gcm", key("token-encryption"), Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(enc, "base64url")), d.final()]).toString("utf8");
}

/** Shared secret the Netlify scheduled function sends to /api/cron/*. Same derivation in netlify/functions. */
export function cronSecret() {
  return key("cron").toString("hex");
}

/** Encrypt bytes (uploaded files): 12-byte IV + 16-byte tag + ciphertext. */
export function encryptBytes(plain: Buffer, purpose = "onboarding-files") {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(purpose), iv);
  const enc = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]);
}

export function decryptBytes(payload: Buffer, purpose = "onboarding-files") {
  const d = createDecipheriv("aes-256-gcm", key(purpose), payload.subarray(0, 12));
  d.setAuthTag(payload.subarray(12, 28));
  return Buffer.concat([d.update(payload.subarray(28)), d.final()]);
}

/** HMAC for short-lived signed links (e.g. file downloads). */
export function sign(value: string, purpose = "signed-link") {
  return createHmac("sha256", key(purpose)).update(value).digest("base64url");
}
