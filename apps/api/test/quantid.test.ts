import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { callback, start } from "../src/quantid";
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

/** Starts a flow in an enabled env and returns what the callback needs. */
async function startFlow(e = on()) {
  const res = await start(e);
  const location = new URL(res.headers.get("location") ?? "");
  return {
    res,
    state: location.searchParams.get("state") ?? "",
    cookie: cookieValue(res),
    location,
  };
}

const cb = (e: typeof env, params: Record<string, string>, cookie?: string) => {
  const url = new URL(REDIRECT);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const headers: Record<string, string> = {};
  if (cookie !== undefined) headers.cookie = `qc_flow=${cookie}`;
  return callback(e, new Request(url, { headers }));
};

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
    const res = await start({ ...on(), QUANTID_ENABLED: "true" } as typeof env);
    expect(res.status).toBe(404);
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
    expect(row?.state_hash).not.toBe(state);
    expect(row?.cookie_hash).not.toBe(cookie);
  });

  it("fails closed with 503 when issuer or redirect is not HTTPS", async () => {
    expect((await start(on({ QUANTID_ISSUER: "http://id.quantmail.in/oidc" }))).status).toBe(503);
    expect((await start(on({ QUANTID_REDIRECT_URI: "quantchat://auth/quantid/callback" }))).status).toBe(503);
    expect((await start(on({ QUANTID_CLIENT_ID: "" }))).status).toBe(503);
  });
});

describe("QuantID callback validation, enabled", () => {
  it("refuses a callback with no cookie", async () => {
    const { state } = await startFlow();
    const res = await cb(on(), { state, code: "c", iss: ISSUER });
    expect(res.status).toBe(400);
  });

  it("refuses a callback with a cookie from another browser", async () => {
    const { state } = await startFlow();
    const res = await cb(on(), { state, code: "c", iss: ISSUER }, "not-the-cookie");
    expect(res.status).toBe(400);
  });

  it("refuses an unknown state", async () => {
    const { cookie } = await startFlow();
    const res = await cb(on(), { state: "unknown-state", code: "c", iss: ISSUER }, cookie);
    expect(res.status).toBe(400);
  });

  it("refuses a missing or wrong iss (RFC 9207 is required in this slice)", async () => {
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
    await env.DB.prepare("UPDATE quantid_flows SET expires_at = 0 WHERE state_hash = ?").bind(await sha256Hex(state)).run();
    expect((await cb(on(), { state, code: "c", iss: ISSUER }, cookie)).status).toBe(400);
  });

  it("accepts one valid callback, then refuses a replay of the same state", async () => {
    const { state, cookie } = await startFlow();
    const first = await cb(on(), { state, code: "c", iss: ISSUER }, cookie);
    // This slice stops before the token exchange, so a valid flow ends with 503 and no session.
    expect(first.status).toBe(503);
    const replay = await cb(on(), { state, code: "c", iss: ISSUER }, cookie);
    expect(replay.status).toBe(400);
  });

  it("lets exactly one of two concurrent callbacks consume the flow", async () => {
    const { state, cookie } = await startFlow();
    const [a, b] = await Promise.all([
      cb(on(), { state, code: "c1", iss: ISSUER }, cookie),
      cb(on(), { state, code: "c2", iss: ISSUER }, cookie),
    ]);
    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual([400, 503]);
  });

  it("never issues a session, token, or user on any callback path", async () => {
    const before = await Promise.all(["users", "sessions", "invites"].map(count));
    const { state, cookie } = await startFlow();
    await cb(on(), { state, code: "c", iss: ISSUER }, cookie);
    expect(await Promise.all(["users", "sessions", "invites"].map(count))).toEqual(before);
  });
});

async function sha256Hex(value: string): Promise<string> {
  const { createHash } = await import("node:crypto");
  return createHash("sha256").update(value).digest("hex");
}
