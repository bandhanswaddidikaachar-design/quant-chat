/**
 * Media storage in R2. HuLa's "minio" path does a plain PUT to `uploadUrl`, so the Worker hands out a
 * short-lived signed URL to itself and streams the body into R2. No S3 keys are needed.
 */
import type { AuthedCtx } from "./context";
import { randomHex, sign, unsign } from "./crypto";
import { userStub, type Env } from "./env";
import { ApiError, str } from "./http";

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const DAILY_BYTES = 200 * 1024 * 1024;
const UPLOAD_TTL_MS = 10 * 60 * 1000;
const INLINE = /^(image\/(png|jpe?g|gif|webp|heic|heif|bmp)|audio\/[\w.+-]+|video\/[\w.+-]+)$/i;

interface Grant {
  key: string;
  uid: number;
  exp: number;
}

export async function uploadToken(c: AuthedCtx) {
  if (!(await userStub(c.env, c.session.uid).hit("upload", 100, 24 * 3600_000))) throw new ApiError(429, "Daily upload limit reached");
  const scene = String(c.input.scene ?? "").toLowerCase().replace(/[^a-z]/g, "").slice(0, 16) || "chat";
  const fileName = str(c.input.fileName, "fileName", 255);
  const ext = /\.([a-zA-Z0-9]{1,8})$/.exec(fileName)?.[1].toLowerCase();
  const key = `${scene}/${c.session.uid}/${randomHex(16)}${ext ? `.${ext}` : ""}`;
  // The "upload:" purpose prefix keeps these grants from passing as access tokens, and the reverse.
  const grant = sign({ key, uid: c.session.uid, exp: Date.now() + UPLOAD_TTL_MS } satisfies Grant, `upload:${c.env.TOKEN_SECRET}`);
  return { uploadUrl: `${c.origin}/upload/${grant}`, downloadUrl: `${c.origin}/files/${key}` };
}

export async function handleUpload(env: Env, request: Request, token: string): Promise<Response> {
  const grant = unsign<Grant>(token, `upload:${env.TOKEN_SECRET}`);
  if (!env.TOKEN_SECRET || !grant || grant.exp < Date.now()) return new Response("Invalid or expired upload link", { status: 403 });
  const length = Number(request.headers.get("content-length"));
  if (!request.body || !Number.isSafeInteger(length) || length <= 0) return new Response("Content-Length required", { status: 411 });
  if (length > MAX_UPLOAD_BYTES) return new Response("File too large", { status: 413 });
  // The second check stops a still-valid link from restoring a file the operator took down.
  if ((await env.MEDIA.head(grant.key)) || (await env.MEDIA.head(`_removed/${grant.key}`))) {
    return new Response("Already uploaded", { status: 409 });
  }
  if (!(await userStub(env, grant.uid).hit("upload-bytes", DAILY_BYTES, 24 * 3600_000, length))) {
    return new Response("Daily upload limit reached", { status: 429 });
  }
  const contentType = (request.headers.get("content-type") ?? "").slice(0, 100) || "application/octet-stream";
  await env.MEDIA.put(grant.key, request.body, { httpMetadata: { contentType } });
  return new Response(null, { status: 200 });
}

/** Files are addressed by a 128-bit random key; the URL is the capability. */
export async function handleDownload(env: Env, request: Request, key: string): Promise<Response> {
  if (key.startsWith("_removed/")) return new Response("Not found", { status: 404 });
  const object = await env.MEDIA.get(key, { range: request.headers, onlyIf: request.headers });
  if (!object) return new Response("Not found", { status: 404 });
  const type = object.httpMetadata?.contentType ?? "";
  const inline = INLINE.test(type);
  const headers = new Headers({
    "content-type": inline ? type : "application/octet-stream",
    "content-disposition": inline ? "inline" : "attachment",
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; sandbox",
    // Stories are deleted after 24 hours, so a viewer's cache must not keep them for a year.
    "cache-control": key.startsWith("story/") ? "private, max-age=300" : "private, max-age=31536000, immutable",
    "accept-ranges": "bytes",
    etag: object.httpEtag,
  });
  if (!("body" in object)) return new Response(null, { status: 304, headers });
  const range = object.range as { offset?: number; length?: number } | undefined;
  if (request.headers.has("range") && range) {
    const start = range.offset ?? 0;
    const end = start + (range.length ?? object.size - start) - 1;
    headers.set("content-range", `bytes ${start}-${end}/${object.size}`);
    return new Response(object.body, { status: 206, headers });
  }
  headers.set("content-length", String(object.size));
  return new Response(object.body, { headers });
}
