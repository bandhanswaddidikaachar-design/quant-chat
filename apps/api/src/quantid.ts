/**
 * QuantID sign-in, web only, server-initiated (contract v4). Disabled by default.
 *
 * This slice covers start and callback validation only. It does not exchange the code, verify an ID token,
 * create a session, link an account, or accept a return route. Those steps need the QuantID client row, the
 * phone claim, and the host decision, none of which exist yet.
 *
 * With QUANTID_ENABLED unset, every path returns 404 and touches no database.
 */
import { createHash, randomBytes } from "node:crypto";
import type { Env } from "./env";
import { sha256 } from "./crypto";

const FLOW_TTL_MS = 5 * 60 * 1000;
const COOKIE = "qc_flow";
const COOKIE_PATH = "/auth/quantid";
// `phone` is requested so the provider can return phone_number_verified. This slice does not read it.
const SCOPE = "openid profile email phone";
const NO_STORE = "no-store";

export interface QuantIdConfig {
  issuer: string;
  clientId: string;
  redirectUri: string;
}

const httpsUrl = (value: string): boolean => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.hash && !url.username && !url.password;
  } catch {
    return false;
  }
};

/** Returns the config only when every value is present and HTTPS. Anything else fails closed. */
export function quantIdConfig(env: Env): QuantIdConfig | null {
  const issuer = env.QUANTID_ISSUER ?? "";
  const clientId = env.QUANTID_CLIENT_ID ?? "";
  const redirectUri = env.QUANTID_REDIRECT_URI ?? "";
  if (!httpsUrl(issuer) || !httpsUrl(redirectUri) || !clientId) return null;
  return { issuer: issuer.replace(/\/+$/, ""), clientId, redirectUri };
}

const text = (status: number, body: string, headers: Record<string, string> = {}): Response =>
  new Response(body, { status, headers: { "cache-control": NO_STORE, "content-type": "text/plain; charset=utf-8", ...headers } });

const notFound = (): Response => text(404, "Not found");
const unavailable = (): Response => text(503, "Sign-in is not available yet.");
const refused = (cookie?: string): Response =>
  text(400, "Sign-in failed. Start again.", cookie ? { "set-cookie": cookie } : {});

const token = (): string => randomBytes(32).toString("base64url");

const cookieHeader = (value: string, maxAgeSeconds: number): string =>
  `${COOKIE}=${value}; Max-Age=${maxAgeSeconds}; Path=${COOKIE_PATH}; HttpOnly; Secure; SameSite=Lax`;

const clearCookie = cookieHeader("", 0);

/** Reads one cookie by name from a Cookie header. Values are base64url, so no decoding is needed. */
function readCookie(header: string, name: string): string | null {
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name && rest.length > 0) return rest.join("=");
  }
  return null;
}

export async function start(env: Env): Promise<Response> {
  if (env.QUANTID_ENABLED !== "1") return notFound();
  const cfg = quantIdConfig(env);
  if (!cfg) return unavailable();

  const state = token();
  const nonce = token();
  const verifier = token();
  const cookie = token();
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const now = Date.now();

  await env.DB.batch([
    env.DB.prepare("DELETE FROM quantid_flows WHERE expires_at < ?").bind(now),
    env.DB.prepare("INSERT INTO quantid_flows (state_hash, cookie_hash, verifier, nonce, expires_at) VALUES (?, ?, ?, ?, ?)").bind(
      sha256(state),
      sha256(cookie),
      verifier,
      nonce,
      now + FLOW_TTL_MS,
    ),
  ]);

  const target = new URL(`${cfg.issuer}/auth`);
  target.search = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: cfg.redirectUri,
    response_type: "code",
    scope: SCOPE,
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: "S256",
  }).toString();

  return new Response(null, {
    status: 302,
    headers: {
      location: target.toString(),
      "set-cookie": cookieHeader(cookie, FLOW_TTL_MS / 1000),
      "cache-control": NO_STORE,
    },
  });
}

export async function callback(env: Env, request: Request): Promise<Response> {
  if (env.QUANTID_ENABLED !== "1") return notFound();
  const cfg = quantIdConfig(env);
  if (!cfg) return unavailable();

  const url = new URL(request.url);
  const state = url.searchParams.get("state") ?? "";
  const code = url.searchParams.get("code") ?? "";
  const cookie = readCookie(request.headers.get("cookie") ?? "", COOKIE);
  // Clear the flow cookie on every callback reply, so a finished or failed attempt cannot be retried from this browser.
  if (url.searchParams.has("error")) return refused(clearCookie);
  if (!state || !code || !cookie) return refused(clearCookie);
  // RFC 9207: the authorization response must name this issuer. Required, not optional, in this slice.
  if (url.searchParams.get("iss") !== cfg.issuer) return refused(clearCookie);

  // Single use, bound to the browser that started the flow, and unexpired. Two concurrent callbacks match at most one row.
  const row = await env.DB.prepare(
    `UPDATE quantid_flows SET consumed_at = ?1
     WHERE state_hash = ?2 AND cookie_hash = ?3 AND consumed_at IS NULL AND expires_at > ?1
     RETURNING state_hash`,
  )
    .bind(Date.now(), sha256(state), sha256(cookie))
    .first<{ state_hash: string }>();
  if (!row) return refused(clearCookie);

  // Slice boundary: the code exchange and ID-token verification are not implemented. Nothing is issued here.
  return text(503, "Sign-in is not available yet.", { "set-cookie": clearCookie });
}
