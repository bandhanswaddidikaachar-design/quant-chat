import { Buffer } from "node:buffer";
import { createHash, createHmac, randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";

// OWASP scrypt setting with 16 MiB memory. Runs inside a Durable Object (30 s CPU), never in the Worker (10 ms on free).
const N = 16384;
const R = 8;
const P = 5;

const derive = (password: string, salt: Buffer): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    scrypt(password, salt, 32, { N, r: R, p: P, maxmem: 64 * 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key)));
  });

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString("base64")}$${(await derive(password, salt)).toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [, salt, hash] = stored.split("$");
  const expected = Buffer.from(hash, "base64");
  const actual = await derive(password, Buffer.from(salt, "base64"));
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export const sha256 = (value: string): string => createHash("sha256").update(value).digest("hex");
export const randomToken = (): string => randomBytes(32).toString("base64url");
export const randomHex = (bytes: number): string => randomBytes(bytes).toString("hex");

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
/** Six characters because HuLa's signup form caps the code field at six. */
export const inviteCode = (): string => Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");

export function safeEqual(a: string, b: string): boolean {
  return timingSafeEqual(Buffer.from(sha256(a)), Buffer.from(sha256(b)));
}

const mac = (data: string, secret: string) => createHmac("sha256", secret).update(data).digest("base64url");

export function sign(payload: object, secret: string): string {
  if (!secret) throw new Error("TOKEN_SECRET is not set");
  const data = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${data}.${mac(data, secret)}`;
}

/** Returns the payload if the signature is valid. Expiry is the caller's decision. */
export function unsign<T>(token: string, secret: string): T | null {
  const [data, signature] = token.split(".");
  if (!secret || !data || !signature || !safeEqual(signature, mac(data, secret))) return null;
  return JSON.parse(Buffer.from(data, "base64url").toString()) as T;
}
