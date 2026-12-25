import type { AuthedCtx, Ctx, Session } from "./context";
import { inviteCode, randomHex, randomToken, safeEqual, sha256, sign, unsign } from "./crypto";
import { guardStub, userStub, type Env } from "./env";
import { ApiError, bad, id, str } from "./http";

// A day, because HuLa reconnects its socket with whatever token it was started with. Revocation is checked on every call.
const ACCESS_TTL_MS = 24 * 60 * 60 * 1000;
const REFRESH_TTL_MS = 30 * 24 * 3600 * 1000;
const REUSE_GRACE_MS = 60 * 1000;
const INVITE_TTL_MS = 7 * 24 * 3600 * 1000;

interface AccessClaims {
  uid: number;
  sid: number;
  exp: number;
}

const accessToken = (env: Env, uid: number, sid: number) =>
  sign({ uid, sid, exp: Date.now() + ACCESS_TTL_MS } satisfies AccessClaims, env.TOKEN_SECRET);

export async function authenticate(env: Env, token: string): Promise<Session> {
  const claims = token ? unsign<AccessClaims>(token, env.TOKEN_SECRET) : null;
  if (!claims || !claims.sid) throw new ApiError(401, "Please log in again");
  if (claims.exp <= Date.now()) throw new ApiError(406, "Access token expired");
  const row = await env.DB.prepare(
    `SELECT s.client_id FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.id = ? AND s.user_id = ? AND s.revoked_at IS NULL AND s.expires_at > ? AND u.status = 0`,
  )
    .bind(claims.sid, claims.uid, Date.now())
    .first<{ client_id: string }>();
  if (!row) throw new ApiError(401, "Please log in again");
  return { uid: claims.uid, sid: claims.sid, clientId: row.client_id };
}

async function throttle(env: Env, key: string, max: number, windowMs: number): Promise<void> {
  if (!(await guardStub(env, key).hit("n", max, windowMs))) throw new ApiError(429, "Too many attempts, try again later");
}

/**
 * A tight limit per caller and a loose one per account. Devices that have signed in before skip the
 * account-wide one, so strangers spread over many addresses cannot lock the owner out of them.
 */
async function throttleAccount(c: Ctx, key: string, perIp: number, total: number, knownDevice = false): Promise<void> {
  await throttle(c.env, `${key}:ip:${c.ip}`, perIp, 900_000);
  if (!knownDevice) await throttle(c.env, `${key}:all`, total, 3600_000);
}

const email = (value: unknown): string => {
  const v = str(value, "email", 254, 3).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) bad("Invalid email");
  return v;
};

const password = (value: unknown): string => {
  const v = str(value, "password", 128);
  if (v.length < 8) bad("Password must be at least 8 characters");
  return v;
};

/** Consumes a one-time invite or reset code. */
async function redeem(c: Ctx, address: string): Promise<void> {
  await throttle(c.env, `ip:${c.ip}:redeem`, 20, 3600_000);
  await throttleAccount(c, `code:${address}`, 5, 50);
  const code = str(c.input.code, "code", 16, 1).trim().toUpperCase();
  const used = await c.env.DB.prepare(
    "UPDATE invites SET used_at = ?1 WHERE email = ?2 AND code_hash = ?3 AND used_at IS NULL AND expires_at > ?1 RETURNING email",
  )
    .bind(Date.now(), address, sha256(code))
    .first();
  if (!used) throw new ApiError(403, "Invalid or expired invite code");
}

export async function register(c: Ctx) {
  const address = email(c.input.email);
  const secret = password(c.input.password);
  if (c.input.confirmPassword !== undefined && c.input.confirmPassword !== secret) bad("Passwords do not match");
  const name = str(c.input.nickName, "nickName", 32, 1).trim();
  const avatar = /^\d{3}$/.test(String(c.input.avatar)) ? String(c.input.avatar) : "001";
  // Redeem first, so only someone holding a code can learn whether an email is registered.
  await redeem(c, address);
  if (await c.env.DB.prepare("SELECT 1 FROM users WHERE email = ?").bind(address).first()) {
    throw new ApiError(409, "This email is already registered");
  }
  const hash = await guardStub(c.env, `login:${address}`).hash(secret);
  const now = Date.now();
  await c.env.DB.prepare(
    "INSERT INTO users (account, email, pass_hash, name, avatar, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(`qc${randomHex(5)}`, address, hash, name, avatar, now, now)
    .run();
  return "ok";
}

export async function resetPassword(c: Ctx) {
  const address = email(c.input.email);
  const secret = password(c.input.password);
  await redeem(c, address);
  const hash = await guardStub(c.env, `login:${address}`).hash(secret);
  const user = await c.env.DB.prepare("UPDATE users SET pass_hash = ? WHERE email = ? RETURNING id")
    .bind(hash, address)
    .first<{ id: number }>();
  if (user) {
    await c.env.DB.batch([
      c.env.DB.prepare("UPDATE sessions SET revoked_at = ? WHERE user_id = ?").bind(Date.now(), user.id),
      c.env.DB.prepare("UPDATE agent_grants SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL").bind(Date.now(), user.id),
    ]);
    await userStub(c.env, user.id).disconnect();
  }
  return true;
}

export async function login(c: Ctx) {
  const account = str(c.input.account, "account", 254, 1).trim().toLowerCase();
  const secret = str(c.input.password, "password", 128, 1);
  const clientId = str(c.input.clientId, "clientId", 128, 1);
  await throttle(c.env, `ip:${c.ip}:login`, 30, 600_000);
  const known = await c.env.DB.prepare(
    "SELECT 1 FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.client_id = ?1 AND (u.email = ?2 OR u.account = ?2)",
  )
    .bind(clientId, account)
    .first();
  await throttleAccount(c, `login:${account}`, 10, 100, known !== null);
  const user = await c.env.DB.prepare("SELECT id, pass_hash, status FROM users WHERE email = ?1 OR account = ?1")
    .bind(account)
    .first<{ id: number; pass_hash: string; status: number }>();
  const valid = await guardStub(c.env, `login:${account}`).verify(secret, user?.pass_hash ?? null);
  if (!user || !valid || user.status !== 0) throw new ApiError(400, "Wrong account or password");

  const refreshToken = randomToken();
  const now = Date.now();
  const [, , session] = await c.env.DB.batch<{ id: number }>([
    c.env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND (revoked_at IS NOT NULL OR expires_at < ?)").bind(user.id, now),
    c.env.DB.prepare("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND client_id = ?").bind(now, user.id, clientId),
    c.env.DB.prepare("INSERT INTO sessions (user_id, client_id, refresh_hash, expires_at) VALUES (?, ?, ?, ?) RETURNING id").bind(
      user.id,
      clientId,
      sha256(refreshToken),
      now + REFRESH_TTL_MS,
    ),
  ]);
  return {
    token: accessToken(c.env, user.id, session.results[0].id),
    refreshToken,
    client: clientId,
    uid: String(user.id),
    expire: String(Math.floor(ACCESS_TTL_MS / 1000)),
  };
}

export async function refresh(c: Ctx) {
  const hash = sha256(str(c.input.refreshToken, "refreshToken", 128, 1));
  const now = Date.now();
  // The previous token stays valid briefly so a lost response does not sign the device out.
  const session = await c.env.DB.prepare(
    `SELECT s.id, s.user_id, s.refresh_hash FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE (s.refresh_hash = ?1 OR (s.prev_refresh_hash = ?1 AND s.rotated_at > ?3))
       AND s.revoked_at IS NULL AND s.expires_at > ?2 AND u.status = 0`,
  )
    .bind(hash, now, now - REUSE_GRACE_MS)
    .first<{ id: number; user_id: number; refresh_hash: string }>();
  if (!session) throw new ApiError(401, "Please log in again");
  const next = randomToken();
  await c.env.DB.prepare(
    "UPDATE sessions SET refresh_hash = ?, prev_refresh_hash = ?, rotated_at = ?, expires_at = ? WHERE id = ?",
  )
    .bind(sha256(next), session.refresh_hash, now, now + REFRESH_TTL_MS, session.id)
    .run();
  return { token: accessToken(c.env, session.user_id, session.id), refreshToken: next };
}

export async function logout(c: AuthedCtx) {
  await c.env.DB.prepare("UPDATE sessions SET revoked_at = ? WHERE id = ?").bind(Date.now(), c.session.sid).run();
  await userStub(c.env, c.session.uid).disconnect(c.session.sid);
  return true;
}

// Operator routes, guarded by the ADMIN_TOKEN secret.
export async function requireAdmin(env: Env, ip: string, token: string): Promise<void> {
  await throttle(env, `ip:${ip}:admin`, 60, 600_000);
  if (!env.ADMIN_TOKEN || !safeEqual(token, env.ADMIN_TOKEN)) throw new ApiError(403, "Forbidden");
}

export async function adminInvite(c: Ctx) {
  const address = email(c.input.email);
  const code = inviteCode();
  await c.env.DB.prepare(
    `INSERT INTO invites (email, code_hash, expires_at) VALUES (?1, ?2, ?3)
     ON CONFLICT(email) DO UPDATE SET code_hash = ?2, expires_at = ?3, used_at = NULL`,
  )
    .bind(address, sha256(code), Date.now() + INVITE_TTL_MS)
    .run();
  return { email: address, code };
}

export async function adminSetStatus(c: Ctx) {
  const uid = id(c.input.uid, "uid");
  const disabled = c.input.disabled === true;
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE users SET status = ? WHERE id = ? AND status <> 2").bind(disabled ? 1 : 0, uid),
    c.env.DB.prepare("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND ? = 1").bind(Date.now(), uid, disabled ? 1 : 0),
  ]);
  if (disabled) await userStub(c.env, uid).disconnect();
  return true;
}
