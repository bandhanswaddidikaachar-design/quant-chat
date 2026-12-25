/** Profile, friend requests and friends. */
import { limit, type AuthedCtx } from "./context";
import { userStub, type Env } from "./env";
import { ApiError, bad, bool, id, idList, str } from "./http";
import { blockedBetween } from "./safety";

interface UserRow {
  id: number;
  account: string;
  email: string;
  name: string;
  avatar: string;
  sex: number;
  resume: string;
  online: number;
  last_seen_at: number;
}

const USER_COLUMNS = "id, account, email, name, avatar, sex, resume, online, last_seen_at";

export const presence = (online: number) => (online ? 1 : 2);

/** A built-in avatar number or a file on this server. */
export function avatarValue(value: unknown, origin: string): string {
  const v = str(value, "avatar", 512, 1);
  if (!/^\d{3}$/.test(v) && !v.startsWith(`${origin}/files/`)) bad("Invalid avatar");
  return v;
}

export async function userInfo(c: AuthedCtx) {
  const u = (await c.env.DB.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`).bind(c.session.uid).first<UserRow>())!;
  return {
    uid: String(u.id),
    account: u.account,
    email: u.email,
    name: u.name,
    avatar: u.avatar,
    sex: u.sex,
    resume: u.resume,
    userStateId: "0",
    modifyNameChance: 1,
    avatarUpdateTime: u.last_seen_at,
    context: false,
    num: 0,
    wearingItemId: null,
    itemIds: [],
  };
}

export async function updateInfo(c: AuthedCtx) {
  const name = c.input.name === undefined ? null : str(c.input.name, "name", 32, 1).trim();
  const resume = c.input.resume === undefined ? null : str(c.input.resume, "resume", 200);
  const sex = c.input.sex === undefined ? null : Number(c.input.sex) === 2 ? 2 : 1;
  const avatar = c.input.avatar ? avatarValue(c.input.avatar, c.origin) : null;
  await c.env.DB.prepare(
    "UPDATE users SET name = COALESCE(?, name), resume = COALESCE(?, resume), sex = COALESCE(?, sex), avatar = COALESCE(?, avatar) WHERE id = ?",
  )
    .bind(name, resume, sex, avatar, c.session.uid)
    .run();
  return null;
}

export async function updateAvatar(c: AuthedCtx) {
  await c.env.DB.prepare("UPDATE users SET avatar = ? WHERE id = ?")
    .bind(avatarValue(c.input.avatar, c.origin), c.session.uid)
    .run();
  return null;
}

/** Profiles are visible for yourself, friends, people you share a chat with and pending requests. */
export async function usersByIds(c: AuthedCtx) {
  const ids = idList(c.input.uidList ?? [], "uidList", 500);
  const { results } = await c.env.DB.prepare(
    `SELECT ${USER_COLUMNS} FROM users WHERE id IN (SELECT value FROM json_each(?1)) AND (
       id = ?2
       OR id IN (SELECT friend_id FROM friends WHERE user_id = ?2)
       OR id IN (SELECT b.user_id FROM members a JOIN members b ON b.room_id = a.room_id WHERE a.user_id = ?2)
       OR id IN (SELECT from_id FROM applies WHERE to_id = ?2))`,
  )
    .bind(JSON.stringify(ids), c.session.uid)
    .all<UserRow>();
  return results.map((u) => ({
    uid: String(u.id),
    name: u.name,
    avatar: u.avatar,
    account: u.account,
    sex: u.sex,
    resume: u.resume,
    userStateId: "0",
    itemIds: [],
    lastOptTime: u.last_seen_at,
    needRefresh: true,
  }));
}

/** Exact match on account or email only, so the directory cannot be listed. */
export async function searchUsers(c: AuthedCtx) {
  await limit(c.env, c.session.uid, "search", 20, 60_000);
  const key = str(c.input.key, "key", 254, 1).trim().toLowerCase();
  const { results } = await c.env.DB.prepare(
    `SELECT id, account, name, avatar FROM users WHERE (account = ?1 OR email = ?1) AND status = 0
       AND id NOT IN (SELECT user_id FROM blocks WHERE blocked_id = ?2)`,
  )
    .bind(key, c.session.uid)
    .all<UserRow>();
  return results.map((u) => ({ uid: String(u.id), name: u.name, avatar: u.avatar, account: u.account }));
}

async function unreadApplies(env: Env, uid: number) {
  const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM applies WHERE to_id = ? AND is_read = 0 AND status = 0")
    .bind(uid)
    .first<{ n: number }>();
  return { uid: String(uid), unReadCount4Friend: row!.n, unReadCount4Group: 0 };
}

export async function applyFriend(c: AuthedCtx) {
  await limit(c.env, c.session.uid, "apply", 20, 3600_000);
  const me = c.session.uid;
  const target = id(c.input.targetUid, "targetUid");
  const msg = str(c.input.msg, "msg", 60);
  if (target === me) bad("You cannot add yourself");
  const reachable = await c.env.DB.prepare("SELECT 1 FROM users WHERE id = ? AND status = 0").bind(target).first();
  if (!reachable || (await blockedBetween(c.env.DB, me, target))) {
    throw new ApiError(404, "User not found");
  }
  if (await c.env.DB.prepare("SELECT 1 FROM friends WHERE user_id = ? AND friend_id = ?").bind(me, target).first()) {
    throw new ApiError(409, "You are already friends");
  }
  const now = Date.now();
  let apply = await c.env.DB.prepare(
    "UPDATE applies SET msg = ?, is_read = 0, created_at = ? WHERE from_id = ? AND to_id = ? AND status = 0 RETURNING id",
  )
    .bind(msg, now, me, target)
    .first<{ id: number }>();
  apply ??= await c.env.DB.prepare("INSERT INTO applies (from_id, to_id, msg, created_at) VALUES (?, ?, ?, ?) RETURNING id")
    .bind(me, target, msg, now)
    .first<{ id: number }>();
  await userStub(c.env, target).notify("newApply", await unreadApplies(c.env, target));
  return { id: String(apply!.id), uid: String(me), targetId: String(target), type: 2, msg, status: 0 };
}

export async function handleApply(c: AuthedCtx) {
  const me = c.session.uid;
  const applyId = id(c.input.applyId, "applyId");
  const state = Number(c.input.state);
  if (![1, 2, 3].includes(state)) bad("Invalid state");
  const apply = await c.env.DB.prepare(
    "UPDATE applies SET status = ?, is_read = 1 WHERE id = ? AND to_id = ? AND status = 0 RETURNING from_id",
  )
    .bind(state, applyId, me)
    .first<{ from_id: number }>();
  if (!apply) throw new ApiError(404, "Request not found");
  if (state !== 1) return null;

  const other = apply.from_id;
  const key = `${Math.min(me, other)}:${Math.max(me, other)}`;
  const now = Date.now();
  const room = "(SELECT id FROM rooms WHERE direct_key = ?1)";
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT OR IGNORE INTO rooms (type, direct_key, active_at) VALUES (2, ?1, ?2)").bind(key, now),
    ...[me, other].map((uid) =>
      c.env.DB.prepare(`INSERT OR IGNORE INTO members (room_id, user_id, joined_at) VALUES (${room}, ?2, ?3)`).bind(key, uid, now),
    ),
    ...[
      [me, other],
      [other, me],
    ].map(([a, b]) =>
      c.env.DB.prepare(`INSERT OR IGNORE INTO friends (user_id, friend_id, room_id) VALUES (?2, ?3, ${room})`).bind(key, a, b),
    ),
    c.env.DB.prepare(`UPDATE members SET hide = 0 WHERE room_id = ${room}`).bind(key),
  ]);
  await userStub(c.env, other).notify("requestApprovalFriend", { uid: String(me) });
  return null;
}

export async function noticeUnread(c: AuthedCtx) {
  return unreadApplies(c.env, c.session.uid);
}

export async function noticePage(c: AuthedCtx) {
  const me = c.session.uid;
  const pageNo = Math.max(1, Math.trunc(Number(c.input.pageNo) || 1));
  const pageSize = Math.min(50, Math.max(1, Math.trunc(Number(c.input.pageSize) || 30)));
  if (c.input.applyType === "group") return { pageNo, pageSize, isLast: true, cursor: "", totalRecords: 0, list: [] };
  const { results } = await c.env.DB.prepare(
    `SELECT a.id, a.from_id, a.msg, a.status, a.is_read, a.created_at, u.name, u.avatar
     FROM applies a JOIN users u ON u.id = a.from_id WHERE a.to_id = ? ORDER BY a.id DESC LIMIT ? OFFSET ?`,
  )
    .bind(me, pageSize + 1, (pageNo - 1) * pageSize)
    .all<{ id: number; from_id: number; msg: string; status: number; is_read: number; created_at: number; name: string; avatar: string }>();
  if (bool(c.input.click)) await c.env.DB.prepare("UPDATE applies SET is_read = 1 WHERE to_id = ?").bind(me).run();
  return {
    pageNo,
    pageSize,
    isLast: results.length <= pageSize,
    cursor: "",
    totalRecords: results.length,
    list: results.slice(0, pageSize).map((a) => ({
      id: String(a.id),
      applyId: String(a.id),
      eventType: 1,
      type: 2,
      operateId: String(a.from_id),
      senderId: String(a.from_id),
      senderName: a.name,
      senderAvatar: a.avatar,
      receiverId: String(me),
      roomId: null,
      content: a.msg,
      status: a.status,
      read: a.is_read,
      createTime: a.created_at,
    })),
  };
}

export async function friendPage(c: AuthedCtx) {
  const { results } = await c.env.DB.prepare(
    `SELECT u.id, u.account, u.name, u.avatar, u.online, f.remark FROM friends f JOIN users u ON u.id = f.friend_id
     WHERE f.user_id = ? ORDER BY u.name LIMIT 2000`,
  )
    .bind(c.session.uid)
    .all<UserRow & { remark: string }>();
  return {
    cursor: "",
    isLast: true,
    total: results.length,
    list: results.map((u) => ({
      uid: String(u.id),
      remark: u.remark,
      activeStatus: presence(u.online),
      hideMyPosts: false,
      hideTheirPosts: false,
      name: u.name,
      account: u.account,
      avatar: u.avatar,
    })),
  };
}

export async function deleteFriend(c: AuthedCtx) {
  const me = c.session.uid;
  const target = id(c.input.targetUid, "targetUid");
  await c.env.DB.batch([
    c.env.DB.prepare(
      "UPDATE members SET hide = 1 WHERE room_id IN (SELECT room_id FROM friends WHERE user_id = ? AND friend_id = ?)",
    ).bind(me, target),
    c.env.DB.prepare("DELETE FROM friends WHERE (user_id = ?1 AND friend_id = ?2) OR (user_id = ?2 AND friend_id = ?1)").bind(
      me,
      target,
    ),
  ]);
  await userStub(c.env, target).notify("deleteFriend", { uid: String(me) });
  return true;
}

export async function updateRemark(c: AuthedCtx) {
  await c.env.DB.prepare("UPDATE friends SET remark = ? WHERE user_id = ? AND friend_id = ?")
    .bind(str(c.input.remark, "remark", 32), c.session.uid, id(c.input.targetUid, "targetUid"))
    .run();
  return true;
}
