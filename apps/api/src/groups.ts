/** Group chats. */
import { limit, type AuthedCtx } from "./context";
import { randomHex } from "./crypto";
import { userStub, type Env } from "./env";
import { ApiError, bad, id, idList, str } from "./http";
import { avatarValue, presence } from "./users";

// Each message costs one Durable Object request per member, so keep this low on the free plan.
export const GROUP_MAX = 100;

interface Membership {
  role: number;
  name: string;
  avatar: string;
}

export async function membership(c: AuthedCtx, roomId: number): Promise<Membership> {
  const row = await c.env.DB.prepare(
    `SELECT m.role, r.name, r.avatar FROM members m JOIN rooms r ON r.id = m.room_id
     WHERE m.room_id = ? AND m.user_id = ? AND r.type = 1 AND r.dissolved_at IS NULL`,
  )
    .bind(roomId, c.session.uid)
    .first<Membership>();
  if (!row) throw new ApiError(403, "You are not in this group");
  return row;
}

export const memberIds = async (env: Env, roomId: number): Promise<number[]> =>
  (await env.DB.prepare("SELECT user_id FROM members WHERE room_id = ?").bind(roomId).all<{ user_id: number }>()).results.map(
    (r) => r.user_id,
  );

export async function broadcast(env: Env, uids: number[], type: string, data: unknown): Promise<void> {
  for (let i = 0; i < uids.length; i += 50) {
    await Promise.allSettled(uids.slice(i, i + 50).map((uid) => userStub(env, uid).notify(type, data)));
  }
}

async function requireFriends(c: AuthedCtx, uids: number[]): Promise<void> {
  const row = await c.env.DB.prepare(
    `SELECT COUNT(*) AS n FROM friends WHERE user_id = ?1 AND friend_id IN (SELECT value FROM json_each(?2))
       AND friend_id NOT IN (SELECT blocked_id FROM blocks WHERE user_id = ?1)
       AND friend_id NOT IN (SELECT user_id FROM blocks WHERE blocked_id = ?1)`,
  )
    .bind(c.session.uid, JSON.stringify(uids))
    .first<{ n: number }>();
  if (row!.n !== uids.length) throw new ApiError(403, "You can only add friends");
}

export async function memberList(env: Env, roomId: number, only?: number[]) {
  const { results } = await env.DB.prepare(
    `SELECT u.id, u.account, u.name, u.avatar, u.online, u.last_seen_at, m.my_name, m.role
     FROM members m JOIN users u ON u.id = m.user_id
     WHERE m.room_id = ?1 AND (?2 IS NULL OR u.id IN (SELECT value FROM json_each(?2))) ORDER BY m.role, u.name`,
  )
    .bind(roomId, only ? JSON.stringify(only) : null)
    .all<{ id: number; account: string; name: string; avatar: string; online: number; last_seen_at: number; my_name: string; role: number }>();
  return results.map((u) => ({
    id: String(u.id),
    uid: String(u.id),
    roomId: String(roomId),
    account: u.account,
    name: u.name,
    myName: u.my_name,
    avatar: u.avatar,
    activeStatus: presence(u.online),
    roleId: u.role,
    locPlace: "",
    lastOptTime: u.last_seen_at,
    userStateId: "0",
    wearingItemId: null,
    itemIds: [],
  }));
}

export async function memberChange(env: Env, roomId: number, changeType: number, users: Awaited<ReturnType<typeof memberList>>, also: number[] = []) {
  const current = await memberIds(env, roomId);
  await broadcast(env, [...new Set([...current, ...also])], "memberChange", {
    roomId: String(roomId),
    changeType,
    userList: users,
    totalNum: current.length,
    onlineNum: 0,
  });
}

const addMembers = (env: Env, roomId: number, uids: number[]) =>
  env.DB.prepare(
    `INSERT OR IGNORE INTO members (room_id, user_id, join_msg_id, last_read_msg_id, joined_at)
     SELECT ?1, value, (SELECT COALESCE(MAX(id), 0) FROM messages WHERE room_id = ?1),
       (SELECT COALESCE(MAX(id), 0) FROM messages WHERE room_id = ?1), ?3 FROM json_each(?2)`,
  ).bind(roomId, JSON.stringify(uids), Date.now());

export async function requireGroupModerator(c: AuthedCtx, roomId: number): Promise<void> {
  if ((await membership(c, roomId)).role > 2) throw new ApiError(403, "Only the owner or an admin can do this");
}

/** Adds the caller. The caller of this function has already checked that they were invited. */
export async function joinGroup(c: AuthedCtx, roomId: number): Promise<void> {
  if ((await memberIds(c.env, roomId)).length >= GROUP_MAX) bad(`Groups are limited to ${GROUP_MAX} members`);
  await addMembers(c.env, roomId, [c.session.uid]).run();
  await memberChange(c.env, roomId, 1, await memberList(c.env, roomId, [c.session.uid]));
}

export async function createGroup(c: AuthedCtx) {
  await limit(c.env, c.session.uid, "group", 10, 3600_000);
  const me = c.session.uid;
  const uids = idList(c.input.uidList, "uidList", GROUP_MAX - 1).filter((u) => u !== me);
  if (uids.length === 0) bad("Choose at least one friend");
  await requireFriends(c, uids);
  let name = str(c.input.groupName, "groupName", 32).trim();
  if (!name) {
    const { results } = await c.env.DB.prepare("SELECT name FROM users WHERE id IN (SELECT value FROM json_each(?)) LIMIT 3")
      .bind(JSON.stringify([me, ...uids]))
      .all<{ name: string }>();
    name = results.map((r) => r.name).join(", ").slice(0, 32);
  }
  const room = await c.env.DB.prepare("INSERT INTO rooms (type, name, avatar, account, active_at) VALUES (1, ?, '001', ?, ?) RETURNING id")
    .bind(name, `qg${randomHex(5)}`, Date.now())
    .first<{ id: number }>();
  const roomId = room!.id;
  await c.env.DB.batch([
    addMembers(c.env, roomId, [me, ...uids]),
    c.env.DB.prepare("UPDATE members SET role = 1 WHERE room_id = ? AND user_id = ?").bind(roomId, me),
  ]);
  await memberChange(c.env, roomId, 1, await memberList(c.env, roomId));
  return { id: String(roomId) };
}

export async function inviteMembers(c: AuthedCtx) {
  await limit(c.env, c.session.uid, "invite", 30, 3600_000);
  const roomId = id(c.input.roomId, "roomId");
  await membership(c, roomId);
  const current = new Set(await memberIds(c.env, roomId));
  const uids = idList(c.input.uidList, "uidList", GROUP_MAX).filter((u) => !current.has(u));
  if (uids.length === 0) return null;
  if (current.size + uids.length > GROUP_MAX) bad(`Groups are limited to ${GROUP_MAX} members`);
  await requireFriends(c, uids);
  await addMembers(c.env, roomId, uids).run();
  await memberChange(c.env, roomId, 1, await memberList(c.env, roomId, uids));
  return null;
}

export async function removeMembers(c: AuthedCtx) {
  const roomId = id(c.input.roomId, "roomId");
  const me = await membership(c, roomId);
  const uids = idList(c.input.uidList, "uidList", GROUP_MAX);
  if (me.role > 2) throw new ApiError(403, "Only the owner or an admin can remove members");
  // Admins remove members; only the owner removes admins. Nobody removes the owner.
  const targets = (await memberList(c.env, roomId, uids)).filter((m) => m.roleId > me.role);
  if (targets.length === 0) throw new ApiError(403, "You cannot remove these members");
  const ids = targets.map((t) => Number(t.uid));
  await c.env.DB.prepare("DELETE FROM members WHERE room_id = ? AND user_id IN (SELECT value FROM json_each(?))")
    .bind(roomId, JSON.stringify(ids))
    .run();
  // Someone just removed must not walk back in with a code they saved.
  await c.env.DB.prepare("DELETE FROM qr_codes WHERE kind = 'group' AND target_id = ?").bind(roomId).run();
  await memberChange(c.env, roomId, 2, targets, ids);
  return null;
}

export async function exitGroup(c: AuthedCtx) {
  const roomId = id(c.input.roomId, "roomId");
  const me = await membership(c, roomId);
  if (me.role === 1) {
    // The owner leaving dissolves the group.
    const uids = await memberIds(c.env, roomId);
    await c.env.DB.prepare("UPDATE rooms SET dissolved_at = ? WHERE id = ?").bind(Date.now(), roomId).run();
    await broadcast(c.env, uids, "roomDissolution", String(roomId));
    return true;
  }
  const leaving = await memberList(c.env, roomId, [c.session.uid]);
  await c.env.DB.prepare("DELETE FROM members WHERE room_id = ? AND user_id = ?").bind(roomId, c.session.uid).run();
  await memberChange(c.env, roomId, 3, leaving, [c.session.uid]);
  return true;
}

async function groups(c: AuthedCtx, roomId: number | null) {
  const { results } = await c.env.DB.prepare(
    `SELECT r.id, r.name, r.avatar, r.account, m.role, m.remark, m.my_name,
       (SELECT COUNT(*) FROM members x WHERE x.room_id = r.id) AS member_num,
       (SELECT COUNT(*) FROM members x JOIN users u ON u.id = x.user_id WHERE x.room_id = r.id AND u.online = 1) AS online_num
     FROM members m JOIN rooms r ON r.id = m.room_id
     WHERE m.user_id = ?1 AND r.type = 1 AND r.dissolved_at IS NULL AND (?2 IS NULL OR r.id = ?2)`,
  )
    .bind(c.session.uid, roomId)
    .all<{ id: number; name: string; avatar: string; account: string; role: number; remark: string; my_name: string; member_num: number; online_num: number }>();
  return results.map((g) => ({
    groupId: String(g.id),
    roomId: String(g.id),
    groupName: g.name,
    name: g.name,
    avatar: g.avatar,
    account: g.account,
    roleId: g.role,
    memberNum: g.member_num,
    onlineNum: g.online_num,
    remark: g.remark,
    myName: g.my_name,
    allowScanEnter: false,
  }));
}

export const groupList = (c: AuthedCtx) => groups(c, null);

export async function groupDetail(c: AuthedCtx) {
  const [group] = await groups(c, id(c.input.id, "id"));
  if (!group) throw new ApiError(404, "Group not found");
  return group;
}

export async function groupMembers(c: AuthedCtx) {
  const roomId = id(c.input.roomId, "roomId");
  await membership(c, roomId);
  return memberList(c.env, roomId);
}

export async function updateRoomInfo(c: AuthedCtx) {
  const roomId = id(c.input.id, "id");
  const me = await membership(c, roomId);
  if (me.role > 2) throw new ApiError(403, "Only the owner or an admin can edit the group");
  const name = c.input.name ? str(c.input.name, "name", 32, 1).trim() : me.name;
  const avatar = c.input.avatar ? avatarValue(c.input.avatar, c.origin) : me.avatar;
  await c.env.DB.prepare("UPDATE rooms SET name = ?, avatar = ? WHERE id = ?").bind(name, avatar, roomId).run();
  await broadcast(c.env, await memberIds(c.env, roomId), "roomInfoChange", { roomId: String(roomId), name, avatar });
  return true;
}

export async function updateMyRoomInfo(c: AuthedCtx) {
  const roomId = id(c.input.id, "id");
  await membership(c, roomId);
  const myName = str(c.input.myName, "myName", 32);
  await c.env.DB.prepare("UPDATE members SET my_name = ?, remark = ? WHERE room_id = ? AND user_id = ?")
    .bind(myName, str(c.input.remark, "remark", 32), roomId, c.session.uid)
    .run();
  await broadcast(c.env, await memberIds(c.env, roomId), "myRoomInfoChange", {
    roomId: String(roomId),
    uid: String(c.session.uid),
    myName,
  });
  return true;
}

async function setAdmin(c: AuthedCtx, role: 2 | 3) {
  const roomId = id(c.input.roomId, "roomId");
  const me = await membership(c, roomId);
  if (me.role !== 1) throw new ApiError(403, "Only the owner can change admins");
  const uids = idList(c.input.uidList, "uidList", 20);
  await c.env.DB.prepare("UPDATE members SET role = ? WHERE room_id = ? AND role <> 1 AND user_id IN (SELECT value FROM json_each(?))")
    .bind(role, roomId, JSON.stringify(uids))
    .run();
  await broadcast(c.env, await memberIds(c.env, roomId), "groupSetAdmin", {
    roomId: String(roomId),
    uids: uids.map(String),
    status: role === 2,
  });
  return true;
}

export const addAdmin = (c: AuthedCtx) => setAdmin(c, 2);
export const revokeAdmin = (c: AuthedCtx) => setAdmin(c, 3);
