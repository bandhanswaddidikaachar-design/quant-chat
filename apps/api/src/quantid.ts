/**
 * QuantID sign-in, web only, server-initiated (contract v4). Disabled by default.
 *
 * Start issues a PKCE/state/nonce flow. Callback checks the flow, exchanges the code server-side, and verifies
 * the ID token. It issues no session, creates or links no account, and returns a 503 on success because
 * account issuance is not part of this slice. The phone claim is required, so enabled mode refuses until
 * QuantID emits phone_number_verified.
 *
 * With QUANTID_ENABLED unset, every path returns 404 and touches no database and no network.
 */
import { createHash, randomBytes } from "node:crypto";
import type { Env } from "./env";
import { sha256 } from "./crypto";
import { verifyIdToken, type KeyResolver } from "./quantid-token";

const FLOW_TTL_MS = 5 * 60 * 1000;
const COOKIE = "qc_flow";
const COOKIE_PATH = "/auth/quantid";
// `phone` is requested so the provider can return phone_number_verified.
const SCOPE = "openid profile email phone";
const NO_STORE = "no-store";
const FETCH_TIMEOUT_MS = 5000;
const MAX_BODY_BYTES = 64 * 1024;

export interface QuantIdConfig {
  issuer: string;
  clientId: string;
  redirectUri: string;
}

/** Test seams. Production calls the defaults. */
export interface QuantIdDeps {
  fetch?: typeof fetch;
  keys?: KeyResolver;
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

/** Reads one cookie by name. Values are base64url, so no decoding is needed. */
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

interface Discovery {
  issuer: string;
  token_endpoint: string;
  jwks_uri: string;
}

/** Reads a JSON body with a hard byte cap. Anything larger, or not JSON, is refused. */
async function readJsonCapped(res: Response): Promise<unknown | null> {
  const declared = Number(res.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY_BYTES) return null;
  const buf = await res.arrayBuffer();
  if (buf.byteLength > MAX_BODY_BYTES) return null;
  try {
    return JSON.parse(new TextDecoder().decode(buf));
  } catch {
    return null;
  }
}

/** Same origin as the configured issuer. A discovery document cannot move the code exchange or JWKS to another host. */
const sameOrigin = (value: string, issuer: string): boolean => {
  try {
    return new URL(value).origin === new URL(issuer).origin;
  } catch {
    return false;
  }
};

/** Loads discovery and checks the issuer, then pins token and JWKS endpoints to the issuer origin. Null on any mismatch. */
async function discover(cfg: QuantIdConfig, doFetch: typeof fetch): Promise<Discovery | null> {
  const res = await doFetch(`${cfg.issuer}/.well-known/openid-configuration`, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    redirect: "error",
  });
  if (!res.ok) return null;
  const doc = (await readJsonCapped(res)) as Partial<Discovery> | null;
  if (!doc || doc.issuer !== cfg.issuer) return null;
  if (typeof doc.token_endpoint !== "string" || !httpsUrl(doc.token_endpoint) || !sameOrigin(doc.token_endpoint, cfg.issuer)) return null;
  if (typeof doc.jwks_uri !== "string" || !httpsUrl(doc.jwks_uri) || !sameOrigin(doc.jwks_uri, cfg.issuer)) return null;
  return { issuer: doc.issuer, token_endpoint: doc.token_endpoint, jwks_uri: doc.jwks_uri };
}

/** Exchanges the code with PKCE. Returns the raw id_token only. The body is never logged or stored. */
async function exchangeCode(
  doFetch: typeof fetch,
  discovery: Discovery,
  cfg: QuantIdConfig,
  code: string,
  verifier: string,
): Promise<string | null> {
  const res = await doFetch(discovery.token_endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: cfg.redirectUri,
      client_id: cfg.clientId,
      code_verifier: verifier,
    }).toString(),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    redirect: "error",
  });
  if (!res.ok) return null;
  const body = (await readJsonCapped(res)) as { id_token?: unknown } | null;
  return body && typeof body.id_token === "string" ? body.id_token : null;
}

export async function callback(env: Env, request: Request, deps: QuantIdDeps = {}): Promise<Response> {
  if (env.QUANTID_ENABLED !== "1") return notFound();
  const cfg = quantIdConfig(env);
  if (!cfg) return unavailable();
  const doFetch = deps.fetch ?? fetch;

  const url = new URL(request.url);
  const state = url.searchParams.get("state") ?? "";
  const code = url.searchParams.get("code") ?? "";
  const cookie = readCookie(request.headers.get("cookie") ?? "", COOKIE);
  // Every callback reply clears the flow cookie, so a finished or failed attempt cannot be retried from this browser.
  if (url.searchParams.has("error")) return refused(clearCookie);
  if (!state || !code || !cookie) return refused(clearCookie);
  // RFC 9207: the authorization response must name this issuer. Required here, whatever discovery advertises.
  if (url.searchParams.get("iss") !== cfg.issuer) return refused(clearCookie);

  // Single use, bound to the browser that started the flow, and unexpired. Two concurrent callbacks match at most one row.
  const row = await env.DB.prepare(
    `UPDATE quantid_flows SET consumed_at = ?1
     WHERE state_hash = ?2 AND cookie_hash = ?3 AND consumed_at IS NULL AND expires_at > ?1
     RETURNING verifier, nonce`,
  )
    .bind(Date.now(), sha256(state), sha256(cookie))
    .first<{ verifier: string; nonce: string }>();
  if (!row) return refused(clearCookie);

  const discovery = await discover(cfg, doFetch);
  if (!discovery) return refused(clearCookie);
  const idToken = await exchangeCode(doFetch, discovery, cfg, code, row.verifier);
  const verdict = await verifyIdToken({
    idToken: idToken ?? undefined,
    issuer: cfg.issuer,
    clientId: cfg.clientId,
    jwksUrl: discovery.jwks_uri,
    keys: deps.keys,
    nonce: row.nonce,
    requirePhoneVerified: true,
  });
  if (!verdict.ok) return refused(clearCookie);

  // Verified, but account issuance is out of this slice. No session, user, invite, or link is written here.
  return text(503, "Sign-in is not available yet.", { "set-cookie": clearCookie });
}
