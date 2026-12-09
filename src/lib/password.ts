import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const run = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password.normalize("NFKC"), salt, 64, { N: 16384, r: 8, p: 1 }, (e, k) => (e ? reject(e) : resolve(k))),
  );

export const MIN_PASSWORD = 8;

/** "scrypt$<salt>$<key>", both base64url. */
export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString("base64url")}$${(await run(password, salt)).toString("base64url")}`;
}

export async function checkPassword(password: string, stored: string | null | undefined) {
  const [kind, salt, key] = (stored ?? "").split("$");
  if (kind !== "scrypt" || !salt || !key) {
    // Same work either way, so an account without a password doesn't answer faster.
    await run(password, randomBytes(16));
    return false;
  }
  const want = Buffer.from(key, "base64url");
  const got = await run(password, Buffer.from(salt, "base64url"));
  return want.length === got.length && timingSafeEqual(want, got);
}

export function passwordProblem(password: string) {
  if (password.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`;
  if (password.length > 200) return "That password is too long.";
  return null;
}

/** A reset-link token and the hash we keep of it. */
export function newResetToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
