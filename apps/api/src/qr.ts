/**
 * QR codes for adding a friend or joining a group. The payload keeps HuLa's `type` and id fields and adds
 * a random code, which is what the server trusts: ids are guessable, codes are not. Only hashes are stored.
 */
import { limit, type AuthedCtx } from "./context";
import { randomHex, sha256 } from "./crypto";
import { blockedBetween } from "./safety";
import { joinGroup, requireGroupModerator } from "./groups";
import { ApiError, id, str } from "./http";

const USER_TTL_MS = 30 * 86_400_000;
const GROUP_TTL_MS = 7 * 86_400_000;

async function issue(c: AuthedCtx, kind: "user" | "group", targetId: number, ttl: number) {
  await limit(c.env, c.session.uid, "qr", 30, 3600_000);
  const code = randomHex(16);
  const expireTime = Date.now() + ttl;
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM qr_codes WHERE created_by = ? AND expires_at <= ?").bind(c.session.uid, Date.now()),
    c.env.DB.prepare("INSERT INTO qr_codes (code_hash, kind, target_id, created_by, expires_at) VALUES (?, ?, ?, ?, ?)").bind(
      sha256(code),
      kind,
      targetId,
      c.session.uid,
      expireTime,
    ),
  ]);
  return { code, expireTime };
}

export async function userCode(c: AuthedCtx) {
  const { code, expireTime } = await issue(c, "user", c.session.uid, USER_TTL_MS);
  return { payload: JSON.stringify({ type: "addFriend", uid: String(c.session.uid), code }), expireTime };
}

export async function groupCode(c: AuthedCtx) {
  const roomId = id(c.input.roomId, "roomId");
  await requireGroupModerator(c, roomId);
  const { code, expireTime } = await issue(c, "group", roomId, GROUP_TTL_MS);
  return { payload: JSON.stringify({ type: "scanEnterGroup", roomId: String(roomId), code }), expireTime };
}

export async function revokeUserCodes(c: AuthedCtx) {
  await c.env.DB.prepare("DELETE FROM qr_codes WHERE kind = 'user' AND target_id = ?").bind(c.session.uid).run();
  return true;
}

export async function revokeGroupCodes(c: AuthedCtx) {
  const roomId = id(c.input.roomId, "roomId");
  await requireGroupModerator(c, roomId);
  await c.env.DB.prepare("DELETE FROM qr_codes WHERE kind = 'group' AND target_id = ?").bind(roomId).run();
  return true;
}

const unusable = () => new ApiError(404, "This QR code is no longer valid");

async function lookup(c: AuthedCtx) {
  await limit(c.env, c.session.uid, "qr-scan", 30, 60_000);
  const code = str(c.input.code, "code", 64, 1);
  const row = await c.env.DB.prepare("SELECT kind, target_id, created_by FROM qr_codes WHERE code_hash = ? AND expires_at > ?")
    .bind(sha256(code), Date.now())
    .first<{ kind: "user" | "group"; target_id: number; created_by: number }>();
  if (!row || (await blockedBetween(c.env.DB, c.session.uid, row.created_by))) throw unusable();
  return row;
}

/** The group behind a code, only while whoever made the code can still invite to it. */
async function group(c: AuthedCtx, roomId: number, createdBy: number) {
  const row = await c.env.DB.prepare(
    `SELECT r.name, r.avatar, (SELECT COUNT(*) FROM members WHERE room_id = r.id) AS member_num,
       EXISTS (SELECT 1 FROM members WHERE room_id = r.id AND user_id = ?3) AS joined
     FROM rooms r JOIN members m ON m.room_id = r.id AND m.user_id = ?2 AND m.role <= 2
     JOIN users u ON u.id = m.user_id AND u.status = 0
     WHERE r.id = ?1 AND r.type = 1 AND r.dissolved_at IS NULL`,
  )
    .bind(roomId, createdBy, c.session.uid)
    .first<{ name: string; avatar: string; member_num: number; joined: number }>();
  if (!row) throw unusable();
  return row;
}

/** What to show on the confirmation screen. */
export async function resolve(c: AuthedCtx) {
  const found = await lookup(c);
  if (found.kind === "group") {
    const g = await group(c, found.target_id, found.created_by);
    return { kind: "group", roomId: String(found.target_id), name: g.name, avatar: g.avatar, memberNum: g.member_num, isMember: g.joined === 1 };
  }
  const user = await c.env.DB.prepare(
    `SELECT name, avatar, account, EXISTS (SELECT 1 FROM friends WHERE user_id = ?2 AND friend_id = users.id) AS friend
     FROM users WHERE id = ?1 AND status = 0`,
  )
    .bind(found.target_id, c.session.uid)
    .first<{ name: string; avatar: string; account: string; friend: number }>();
  if (!user) throw unusable();
  return { kind: "user", uid: String(found.target_id), name: user.name, avatar: user.avatar, account: user.account, isFriend: user.friend === 1 };
}

/** Joins the group behind a code. Friends are still added with a request the other person accepts. */
export async function join(c: AuthedCtx) {
  const found = await lookup(c);
  if (found.kind !== "group") throw unusable();
  if (!(await group(c, found.target_id, found.created_by)).joined) await joinGroup(c, found.target_id);
  return { roomId: String(found.target_id) };
}
