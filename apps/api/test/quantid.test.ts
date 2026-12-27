import { env, SELF } from "cloudflare:test";
import { createHash } from "node:crypto";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { describe, expect, it } from "vitest";
import { callback, start, type QuantIdDeps } from "../src/quantid";
import { ORIGIN } from "./helpers";

const ISSUER = "https://id.quantmail.in/oidc";
const REDIRECT = "https://api.example.test/auth/quantid/callback";

// A copy of the test env with QuantID switched on. The DB binding is shared, so rows are real.
const on = (overrides: Record<string, string | undefined> = {}) =>
  ({
    ...env,
    QUANTID_ENABLED: "1",
    QUANTID_ISSUER: ISSUER,
    QUANTID_CLIENT_ID: "quantchat",
    QUANTID_REDIRECT_URI: REDIRECT,
    ...overrides,
  }) as typeof env;

const count = async (table: string): Promise<number> => {
  const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>();
  return row?.n ?? 0;
};

const cookieValue = (res: Response): string => {
  const header = res.headers.get("set-cookie") ?? "";
  return header.split(";")[0].split("=").slice(1).join("=");
};

const sha256Hex = (value: string) => createHash("sha256").update(value).digest("hex");

/** Starts a flow in an enabled env and returns what the callback needs. */
async function startFlow(e = on()) {
  const res = await start(e);
  const location = new URL(res.headers.get("location") ?? "");
  return { res, state: location.searchParams.get("state") ?? "", cookie: cookieValue(res), location };
}

const cb = (e: typeof env, params: Record<string, string>, cookie: string | undefined, deps: QuantIdDeps = {}) => {
  const url = new URL(REDIRECT);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const headers: Record<string, string> = {};
  if (cookie !== undefined) headers.cookie = `qc_flow=${cookie}`;
  return callback(e, new Request(url, { headers }), deps);
};

// Local ES256 key and key set. The token signer and the verifier share it, so nothing reaches the network.
const { publicKey, privateKey } = await generateKeyPair("ES256", { extractable: true });
const jwk = { ...(await exportJWK(publicKey)), kid: "test-kid", alg: "ES256", use: "sig" };
const localKeys = createLocalJWKSet({ keys: [jwk] });

/** Builds a fetch stub for discovery and token exchange. `idToken` is what the provider returns. */
function providerFetch(idToken: string | null, discovery: Record<string, unknown> = {}) {
  const calls: string[] = [];
  const stub = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.endsWith("/.well-known/openid-configuration")) {
      return Response.json({
        issuer: ISSUER,
        token_endpoint: `${ISSUER}/token`,
        jwks_uri: `${ISSUER}/jwks`,
        ...discovery,
      });
    }
    if (url === `${ISSUER}/token`) {
      return idToken === null ? new Response("nope", { status: 400 }) : Response.json({ id_token: idToken });
    }
    return new Response("unexpected", { status: 500 });
  }) as typeof fetch;
  return { fetch: stub, calls } as QuantIdDeps & { calls: string[] };
}

async function signIdToken(overrides: Record<string, unknown> = {}, nonce = "", clientId = "quantchat") {
  const claims: Record<string, unknown> = {
    sub: "quantid-user-1",
    email: "owner@example.test",
    azp: clientId,
    nonce,
    phone_number_verified: true,
    ...overrides,
  };
  for (const key of Object.keys(claims)) if (claims[key] === undefined) delete claims[key];
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "ES256", kid: "test-kid" })
    .setIssuer(ISSUER)
    .setAudience(clientId)
    .setIssuedAt()
    .setExpirationTime("2 min")
    .sign(privateKey);
}

describe("QuantID web sign-in, disabled by default", () => {
  it("answers 404 on both routes when QUANTID_ENABLED is unset", async () => {
    const start = await SELF.fetch(`${ORIGIN}/auth/quantid/start`);
    const back = await SELF.fetch(`${ORIGIN}/auth/quantid/callback?state=x&code=y&iss=z`);
    expect(start.status).toBe(404);
    expect(back.status).toBe(404);
  });

  it("changes no user, invite, session, or flow row on start or callback while disabled", async () => {
    const tables = ["users", "invites", "sessions", "quantid_flows"];
    const before = await Promise.all(tables.map(count));
    await SELF.fetch(`${ORIGIN}/auth/quantid/start`);
    await SELF.fetch(`${ORIGIN}/auth/quantid/callback?state=x&code=y&iss=z`, { headers: { cookie: "qc_flow=y" } });
    expect(await Promise.all(tables.map(count))).toEqual(before);
  });

  it("treats QUANTID_ENABLED as on only when it is exactly \"1\"", async () => {
    expect((await start({ ...on(), QUANTID_ENABLED: "true" } as typeof env)).status).toBe(404);
  });
});

describe("QuantID start, enabled", () => {
  it("redirects to the issuer with S256, state, nonce, and the phone scope", async () => {
    const { res, location } = await startFlow();
    expect(res.status).toBe(302);
    expect(location.origin + location.pathname).toBe(`${ISSUER}/auth`);
    expect(location.searchParams.get("client_id")).toBe("quantchat");
    expect(location.searchParams.get("redirect_uri")).toBe(REDIRECT);
    expect(location.searchParams.get("response_type")).toBe("code");
    expect(location.searchParams.get("code_challenge_method")).toBe("S256");
    expect(location.searchParams.get("scope")).toBe("openid profile email phone");
    expect(location.searchParams.get("state")).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(location.searchParams.get("nonce")).toMatch(/^[A-Za-z0-9_-]{40,}$/);
  });

  it("sets an HttpOnly, Secure, SameSite=Lax flow cookie scoped to the callback path", async () => {
    const { res } = await startFlow();
    const header = res.headers.get("set-cookie") ?? "";
    expect(header).toMatch(/^qc_flow=/);
    expect(header).toContain("HttpOnly");
    expect(header).toContain("Secure");
    expect(header).toContain("SameSite=Lax");
    expect(header).toContain("Path=/auth/quantid");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("stores only hashes of state and cookie, never the plain values", async () => {
    const { state, cookie } = await startFlow();
    const row = await env.DB.prepare("SELECT state_hash, cookie_hash FROM quantid_flows ORDER BY expires_at DESC LIMIT 1").first<{
      state_hash: string;
      cookie_hash: string;
    }>();
    expect(row?.state_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row?.cookie_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row?.state_hash).toBe(sha256Hex(state));
    expect(row?.cookie_hash).toBe(sha256Hex(cookie));
  });

  it("fails closed with 503 when issuer or redirect is not HTTPS", async () => {
    expect((await start(on({ QUANTID_ISSUER: "http://id.quantmail.in/oidc" }))).status).toBe(503);
    expect((await start(on({ QUANTID_REDIRECT_URI: "quantchat://auth/quantid/callback" }))).status).toBe(503);
    expect((await start(on({ QUANTID_CLIENT_ID: "" }))).status).toBe(503);
  });
});

describe("QuantID callback, enabled, before any token is trusted", () => {
  it("refuses a callback with no cookie or a cookie from another browser", async () => {
    const { state } = await startFlow();
    expect((await cb(on(), { state, code: "c", iss: ISSUER }, undefined)).status).toBe(400);
    expect((await cb(on(), { state, code: "c", iss: ISSUER }, "not-the-cookie")).status).toBe(400);
  });

  it("refuses an unknown state", async () => {
    const { cookie } = await startFlow();
    expect((await cb(on(), { state: "unknown-state", code: "c", iss: ISSUER }, cookie)).status).toBe(400);
  });

  it("refuses a missing or wrong iss (RFC 9207 is required)", async () => {
    const { state, cookie } = await startFlow();
    expect((await cb(on(), { state, code: "c" }, cookie)).status).toBe(400);
    expect((await cb(on(), { state, code: "c", iss: "https://evil.example/oidc" }, cookie)).status).toBe(400);
  });

  it("refuses a provider error reply", async () => {
    const { state, cookie } = await startFlow();
    expect((await cb(on(), { state, error: "access_denied", iss: ISSUER }, cookie)).status).toBe(400);
  });

  it("refuses an expired flow", async () => {
    const { state, cookie } = await startFlow();
    await env.DB.prepare("UPDATE quantid_flows SET expires_at = 0 WHERE state_hash = ?").bind(sha256Hex(state)).run();
    expect((await cb(on(), { state, code: "c", iss: ISSUER }, cookie)).status).toBe(400);
  });

  it("lets exactly one of two concurrent callbacks consume the flow", async () => {
    const { state, cookie } = await startFlow();
    const provider = providerFetch(null);
    const [a, b] = await Promise.all([
      cb(on(), { state, code: "c1", iss: ISSUER }, cookie, { fetch: provider.fetch }),
      cb(on(), { state, code: "c2", iss: ISSUER }, cookie, { fetch: provider.fetch }),
    ]);
    // The loser never reaches the provider. The winner fails at the exchange, since the stub returns no id_token.
    expect([a.status, b.status].sort()).toEqual([400, 400]);
    expect(provider.calls.filter((u) => u.endsWith("/token")).length).toBeLessThanOrEqual(1);
  });
});

describe("QuantID callback, token exchange and ID-token verification", () => {
  it("refuses when discovery names a different issuer", async () => {
    const { state, cookie } = await startFlow();
    const provider = providerFetch(null, { issuer: "https://other.example/oidc" });
    expect((await cb(on(), { state, code: "c", iss: ISSUER }, cookie, { fetch: provider.fetch, keys: localKeys })).status).toBe(400);
  });

  it("refuses when the token endpoint is not HTTPS", async () => {
    const { state, cookie } = await startFlow();
    const provider = providerFetch(null, { token_endpoint: "http://id.quantmail.in/token" });
    expect((await cb(on(), { state, code: "c", iss: ISSUER }, cookie, { fetch: provider.fetch, keys: localKeys })).status).toBe(400);
  });

  it("refuses when the provider returns no id_token", async () => {
    const { state, cookie } = await startFlow();
    const provider = providerFetch(null);
    expect((await cb(on(), { state, code: "c", iss: ISSUER }, cookie, { fetch: provider.fetch, keys: localKeys })).status).toBe(400);
  });

  it("accepts a verified token that carries phone_number_verified true, but issues nothing", async () => {
    const before = await Promise.all(["users", "sessions", "invites"].map(count));
    const { state, cookie } = await startFlow();
    const flowNonce = (await env.DB.prepare("SELECT nonce FROM quantid_flows WHERE state_hash = ?").bind(sha256Hex(state)).first<{ nonce: string }>())!.nonce;
    const provider = providerFetch(await signIdToken({}, flowNonce));
    const res = await cb(on(), { state, code: "c", iss: ISSUER }, cookie, { fetch: provider.fetch, keys: localKeys });
    // 503: verified, but the slice stops before account issuance.
    expect(res.status).toBe(503);
    expect(res.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(await Promise.all(["users", "sessions", "invites"].map(count))).toEqual(before);
  });

  it("refuses a token whose phone_number_verified is missing", async () => {
    const { state, cookie } = await startFlow();
    const flowNonce = (await env.DB.prepare("SELECT nonce FROM quantid_flows WHERE state_hash = ?").bind(sha256Hex(state)).first<{ nonce: string }>())!.nonce;
    const provider = providerFetch(await signIdToken({ phone_number_verified: undefined }, flowNonce));
    expect((await cb(on(), { state, code: "c", iss: ISSUER }, cookie, { fetch: provider.fetch, keys: localKeys })).status).toBe(400);
  });

  it("refuses phone_number_verified given as the string \"true\"", async () => {
    const { state, cookie } = await startFlow();
    const flowNonce = (await env.DB.prepare("SELECT nonce FROM quantid_flows WHERE state_hash = ?").bind(sha256Hex(state)).first<{ nonce: string }>())!.nonce;
    const provider = providerFetch(await signIdToken({ phone_number_verified: "true" }, flowNonce));
    expect((await cb(on(), { state, code: "c", iss: ISSUER }, cookie, { fetch: provider.fetch, keys: localKeys })).status).toBe(400);
  });

  it("refuses phone_number_verified false", async () => {
    const { state, cookie } = await startFlow();
    const flowNonce = (await env.DB.prepare("SELECT nonce FROM quantid_flows WHERE state_hash = ?").bind(sha256Hex(state)).first<{ nonce: string }>())!.nonce;
    const provider = providerFetch(await signIdToken({ phone_number_verified: false }, flowNonce));
    expect((await cb(on(), { state, code: "c", iss: ISSUER }, cookie, { fetch: provider.fetch, keys: localKeys })).status).toBe(400);
  });

  it("refuses a token with the wrong nonce", async () => {
    const { state, cookie } = await startFlow();
    const provider = providerFetch(await signIdToken({}, "some-other-nonce"));
    expect((await cb(on(), { state, code: "c", iss: ISSUER }, cookie, { fetch: provider.fetch, keys: localKeys })).status).toBe(400);
  });

  it("refuses a token for another client (aud or azp)", async () => {
    const { state, cookie } = await startFlow();
    const flowNonce = (await env.DB.prepare("SELECT nonce FROM quantid_flows WHERE state_hash = ?").bind(sha256Hex(state)).first<{ nonce: string }>())!.nonce;
    const provider = providerFetch(await signIdToken({}, flowNonce, "some-other-client"));
    expect((await cb(on(), { state, code: "c", iss: ISSUER }, cookie, { fetch: provider.fetch, keys: localKeys })).status).toBe(400);
  });

  it("refuses a token signed by a key outside the trusted set", async () => {
    const { state, cookie } = await startFlow();
    const flowNonce = (await env.DB.prepare("SELECT nonce FROM quantid_flows WHERE state_hash = ?").bind(sha256Hex(state)).first<{ nonce: string }>())!.nonce;
    const attacker = await generateKeyPair("ES256", { extractable: true });
    const forged = await new SignJWT({ sub: "x", nonce: flowNonce, azp: "quantchat", phone_number_verified: true })
      .setProtectedHeader({ alg: "ES256", kid: "test-kid" })
      .setIssuer(ISSUER)
      .setAudience("quantchat")
      .setIssuedAt()
      .setExpirationTime("2 min")
      .sign(attacker.privateKey);
    const provider = providerFetch(forged);
    expect((await cb(on(), { state, code: "c", iss: ISSUER }, cookie, { fetch: provider.fetch, keys: localKeys })).status).toBe(400);
  });

  it("refuses an expired token", async () => {
    const { state, cookie } = await startFlow();
    const flowNonce = (await env.DB.prepare("SELECT nonce FROM quantid_flows WHERE state_hash = ?").bind(sha256Hex(state)).first<{ nonce: string }>())!.nonce;
    const expired = await new SignJWT({ sub: "x", nonce: flowNonce, azp: "quantchat", phone_number_verified: true })
      .setProtectedHeader({ alg: "ES256", kid: "test-kid" })
      .setIssuer(ISSUER)
      .setAudience("quantchat")
      .setIssuedAt(Math.floor(Date.now() / 1000) - 600)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .sign(privateKey);
    const provider = providerFetch(expired);
    expect((await cb(on(), { state, code: "c", iss: ISSUER }, cookie, { fetch: provider.fetch, keys: localKeys })).status).toBe(400);
  });

  it("refuses a multi-audience token that omits azp", async () => {
    const { state, cookie } = await startFlow();
    const flowNonce = (await env.DB.prepare("SELECT nonce FROM quantid_flows WHERE state_hash = ?").bind(sha256Hex(state)).first<{ nonce: string }>())!.nonce;
    const multi = await new SignJWT({ sub: "x", nonce: flowNonce, phone_number_verified: true })
      .setProtectedHeader({ alg: "ES256", kid: "test-kid" })
      .setIssuer(ISSUER)
      .setAudience(["quantchat", "other-client"])
      .setIssuedAt()
      .setExpirationTime("2 min")
      .sign(privateKey);
    const provider = providerFetch(multi);
    expect((await cb(on(), { state, code: "c", iss: ISSUER }, cookie, { fetch: provider.fetch, keys: localKeys })).status).toBe(400);
  });

  it("refuses a token whose single audience is another client", async () => {
    const { state, cookie } = await startFlow();
    const flowNonce = (await env.DB.prepare("SELECT nonce FROM quantid_flows WHERE state_hash = ?").bind(sha256Hex(state)).first<{ nonce: string }>())!.nonce;
    const provider = providerFetch(await signIdToken({}, flowNonce, "other-client"));
    expect((await cb(on(), { state, code: "c", iss: ISSUER }, cookie, { fetch: provider.fetch, keys: localKeys })).status).toBe(400);
  });

  it("refuses a token with iat in the future", async () => {
    const { state, cookie } = await startFlow();
    const flowNonce = (await env.DB.prepare("SELECT nonce FROM quantid_flows WHERE state_hash = ?").bind(sha256Hex(state)).first<{ nonce: string }>())!.nonce;
    const future = await new SignJWT({ sub: "x", nonce: flowNonce, azp: "quantchat", phone_number_verified: true })
      .setProtectedHeader({ alg: "ES256", kid: "test-kid" })
      .setIssuer(ISSUER)
      .setAudience("quantchat")
      .setIssuedAt(Math.floor(Date.now() / 1000) + 3600)
      .setExpirationTime(Math.floor(Date.now() / 1000) + 7200)
      .sign(privateKey);
    const provider = providerFetch(future);
    expect((await cb(on(), { state, code: "c", iss: ISSUER }, cookie, { fetch: provider.fetch, keys: localKeys })).status).toBe(400);
  });

  it("refuses a token whose aud is a string other than the client id", async () => {
    const { state, cookie } = await startFlow();
    const flowNonce = (await env.DB.prepare("SELECT nonce FROM quantid_flows WHERE state_hash = ?").bind(sha256Hex(state)).first<{ nonce: string }>())!.nonce;
    const wrongAud = await new SignJWT({ sub: "x", nonce: flowNonce, azp: "quantchat", phone_number_verified: true })
      .setProtectedHeader({ alg: "ES256", kid: "test-kid" })
      .setIssuer(ISSUER)
      .setAudience("some-api")
      .setIssuedAt()
      .setExpirationTime("2 min")
      .sign(privateKey);
    const provider = providerFetch(wrongAud);
    expect((await cb(on(), { state, code: "c", iss: ISSUER }, cookie, { fetch: provider.fetch, keys: localKeys })).status).toBe(400);
  });

  it("refuses when the token endpoint is on another host, before any code exchange", async () => {
    const { state, cookie } = await startFlow();
    const provider = providerFetch(null, { token_endpoint: "https://evil.example/token" });
    expect((await cb(on(), { state, code: "c", iss: ISSUER }, cookie, { fetch: provider.fetch, keys: localKeys })).status).toBe(400);
    expect(provider.calls.some((u) => u.startsWith("https://evil.example"))).toBe(false);
  });

  it("refuses when jwks_uri is on another host", async () => {
    const { state, cookie } = await startFlow();
    const provider = providerFetch(null, { jwks_uri: "https://evil.example/jwks" });
    expect((await cb(on(), { state, code: "c", iss: ISSUER }, cookie, { fetch: provider.fetch, keys: localKeys })).status).toBe(400);
  });

  it("refuses an oversized discovery body", async () => {
    const { state, cookie } = await startFlow();
    const big = (async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/.well-known/openid-configuration")) {
        return new Response("x".repeat(70 * 1024), { headers: { "content-type": "application/json" } });
      }
      return new Response("unexpected", { status: 500 });
    }) as typeof fetch;
    expect((await cb(on(), { state, code: "c", iss: ISSUER }, cookie, { fetch: big, keys: localKeys })).status).toBe(400);
  });

  it("never issues a session, user, or invite on any callback path", async () => {
    const tables = ["users", "sessions", "invites"];
    const before = await Promise.all(tables.map(count));
    const { state, cookie } = await startFlow();
    await cb(on(), { state, code: "c", iss: ISSUER }, cookie, { fetch: providerFetch(null).fetch });
    expect(await Promise.all(tables.map(count))).toEqual(before);
  });
});
