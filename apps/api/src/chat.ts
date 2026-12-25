/** Conversations, send, sync, read and recall. */
import { limit, type AuthedCtx } from "./context";
import { roomStub } from "./env";
import { ApiError, bad, bool, id, idList, str } from "./http";
import { marksFor, MESSAGE_SELECT, preview, validateBody, wire, type MessageRow } from "./messages";
import { setBlock } from "./safety";

const SYNC_WINDOW_MS = 14 * 24 * 3600 * 1000;
const SYNC_MAX = 2000;

interface ContactRow {
  room_id: number;
  type: number;
  room_name: string;
  room_avatar: string;
  account: string | null;
  active_at: number;
  my_name: string;
  remark: string;
  top: number;
  hide: number;
  shield: number;
  mute: number;
  peer_id: number | null;
  peer_name: string | null;
  peer_avatar: string | null;
  peer_account: string | null;
  friend_remark: string | null;
  last_type: number | null;
  last_body: string | null;
  last_recalled: number | null;
  unread: number;
}

async function contacts(c: AuthedCtx, roomId: number | null) {
  const { results } = await c.env.DB.prepare(
    `SELECT r.id AS room_id, r.type, r.name AS room_name, r.avatar AS room_avatar, r.account, r.active_at,
       me.my_name, me.remark, me.top, me.hide, me.shield, me.mute,
       p.id AS peer_id, p.name AS peer_name, p.avatar AS peer_avatar, p.account AS peer_account, f.remark AS friend_remark,
       l.type AS last_type, l.body AS last_body, l.recalled_by AS last_recalled,
       (SELECT COUNT(*) FROM messages x WHERE x.room_id = r.id AND x.sender_id <> me.user_id
          AND x.id > MAX(me.last_read_msg_id, me.join_msg_id) AND x.recalled_by IS NULL) AS unread
     FROM members me
     JOIN rooms r ON r.id = me.room_id AND r.dissolved_at IS NULL
     LEFT JOIN members pm ON r.type = 2 AND pm.room_id = r.id AND pm.user_id <> me.user_id
     LEFT JOIN users p ON p.id = pm.user_id
     LEFT JOIN friends f ON f.user_id = me.user_id AND f.friend_id = p.id
     LEFT JOIN messages l ON l.id = (SELECT MAX(id) FROM messages WHERE room_id = r.id AND id > me.join_msg_id)
     WHERE me.user_id = ?1 AND (?2 IS NULL OR r.id = ?2)
     ORDER BY me.top DESC, r.active_at DESC`,
  )
    .bind(c.session.uid, roomId)
    .all<ContactRow>();
  return results.map((r) => ({
    id: String(r.room_id),
    detailId: String(r.type === 2 ? r.peer_id : r.room_id),
    roomId: String(r.room_id),
    type: r.type,
    hotFlag: 0,
    name: r.type === 2 ? r.friend_remark || r.peer_name : r.remark || r.room_name,
    avatar: r.type === 2 ? r.peer_avatar : r.room_avatar,
    account: r.type === 2 ? r.peer_account : r.account,
    text: r.last_type === null ? "" : preview(r.last_type, r.last_body!, r.last_recalled !== null),
    activeTime: r.active_at,
    unreadCount: r.unread,
    top: r.top === 1,
    hide: r.hide === 1,
    shield: r.shield === 1,
    muteNotification: r.mute,
    remark: r.type === 2 ? (r.friend_remark ?? "") : r.remark,
    myName: r.my_name,
    operate: 0,
  }));
}

export const contactList = (c: AuthedCtx) => contacts(c, null);

async function one(c: AuthedCtx, roomId: number) {
  const [contact] = await contacts(c, roomId);
  if (!contact) throw new ApiError(404, "Chat not found");
  return contact;
}

export const contactDetail = (c: AuthedCtx) => one(c, id(c.input.id, "id"));

export async function contactDetailByFriend(c: AuthedCtx) {
  // roomType 2: `id` is the friend's uid. Otherwise it is a room id.
  const target = id(c.input.id, "id");
  if (Number(c.input.roomType) !== 2) return one(c, target);
  const friend = await c.env.DB.prepare("SELECT room_id FROM friends WHERE user_id = ? AND friend_id = ?")
    .bind(c.session.uid, target)
    .first<{ room_id: number }>();
  if (!friend) throw new ApiError(404, "Chat not found");
  return one(c, friend.room_id);
}

export async function send(c: AuthedCtx) {
  await limit(c.env, c.session.uid, "send", 30, 10_000);
  const roomId = id(c.input.roomId, "roomId");
  const clientMsgId = str(c.input.id, "id", 64, 1);
  const type = Number(c.input.msgType);
  const body = validateBody(type, c.input.body, c.origin);
  const result = await roomStub(c.env, roomId).send({
    uid: c.session.uid,
    roomId,
    clientId: c.session.clientId,
    clientMsgId,
    type,
    body,
  });
  if (!result.ok) throw new ApiError(result.code, result.msg);
  return result.data;
}

/** All rooms at once, as HuLa expects: the newest messages from the last 14 days, or the ids asked for. */
export async function messageList(c: AuthedCtx) {
  const ids = Array.isArray(c.input.msgIds) && c.input.msgIds.length ? idList(c.input.msgIds, "msgIds", 500) : null;
  // By id: messages of your own chats, plus those quoted by a forwarded "chat history" message you received.
  // Only the server writes type 9, and only from messages the forwarder could read.
  const query = ids
    ? c.env.DB.prepare(
        `${MESSAGE_SELECT} WHERE m.id IN (SELECT value FROM json_each(?2)) AND (
           EXISTS (SELECT 1 FROM members me JOIN rooms r ON r.id = me.room_id AND r.dissolved_at IS NULL
             WHERE me.room_id = m.room_id AND me.user_id = ?1 AND m.id > me.join_msg_id)
           OR m.id IN (SELECT CAST(json_extract(j.value, '$.messageId') AS INTEGER)
             FROM members me2
             JOIN messages mm ON mm.room_id = me2.room_id AND mm.id > me2.join_msg_id AND mm.type = 9 AND mm.recalled_by IS NULL,
             json_each(mm.body, '$.body') j WHERE me2.user_id = ?1)
         ) ORDER BY m.id DESC`,
      ).bind(c.session.uid, JSON.stringify(ids))
    : c.env.DB.prepare(
        `${MESSAGE_SELECT}
         JOIN members me ON me.room_id = m.room_id AND me.user_id = ?1 AND m.id > me.join_msg_id
         JOIN rooms r ON r.id = m.room_id AND r.dissolved_at IS NULL
         WHERE NOT (r.type = 2 AND me.shield = 1 AND m.sender_id <> ?1) AND m.created_at > ?2
         ORDER BY m.id DESC LIMIT ${SYNC_MAX}`,
      ).bind(c.session.uid, Date.now() - SYNC_WINDOW_MS);
  const { results } = await query.all<MessageRow>();
  const marks = await marksFor(
    c.env.DB,
    results.map((row) => row.id),
    c.session.uid,
  );
  return results.reverse().map((row) => wire(row, c.session.uid, marks.get(row.id)));
}

export async function markRead(c: AuthedCtx) {
  await c.env.DB.prepare(
    `UPDATE members SET last_read_msg_id = COALESCE((SELECT MAX(id) FROM messages WHERE room_id = ?1), 0)
     WHERE room_id = ?1 AND user_id = ?2`,
  )
    .bind(id(c.input.roomId, "roomId"), c.session.uid)
    .run();
  return null;
}

export async function readCounts(c: AuthedCtx) {
  // Arrives as msgIds=1, msgIds[]=1 or msgIds=1,2 depending on the client's encoder.
  const raw = c.input.msgIds ?? c.input["msgIds[]"] ?? [];
  const ids = idList(Array.isArray(raw) ? raw : String(raw).split(","), "msgIds", 100);
  const { results } = await c.env.DB.prepare(
    `SELECT m.id,
       SUM(CASE WHEN x.last_read_msg_id >= m.id THEN 1 ELSE 0 END) AS read_count,
       SUM(CASE WHEN x.last_read_msg_id < m.id THEN 1 ELSE 0 END) AS unread_count
     FROM messages m JOIN members x ON x.room_id = m.room_id AND x.user_id <> m.sender_id AND x.join_msg_id < m.id
     WHERE m.sender_id = ?1 AND m.id IN (SELECT value FROM json_each(?2)) GROUP BY m.id`,
  )
    .bind(c.session.uid, JSON.stringify(ids))
    .all<{ id: number; read_count: number; unread_count: number }>();
  return results.map((r) => ({ msgId: String(r.id), readCount: r.read_count, unReadCount: r.unread_count }));
}

export async function recall(c: AuthedCtx) {
  const roomId = id(c.input.roomId, "roomId");
  const result = await roomStub(c.env, roomId).recall(c.session.uid, roomId, id(c.input.msgId, "msgId"));
  if (!result.ok) throw new ApiError(result.code, result.msg);
  return null;
}

async function setFlag(c: AuthedCtx, column: "top" | "hide" | "shield" | "mute", value: number) {
  const done = await c.env.DB.prepare(`UPDATE members SET ${column} = ? WHERE room_id = ? AND user_id = ? RETURNING room_id`)
    .bind(value, id(c.input.roomId, "roomId"), c.session.uid)
    .first();
  if (!done) bad("You are not in this chat");
  return true;
}

/** "Delete chat" hides it for this user until the next message. Also called after leaving a group. */
export async function deleteSession(c: AuthedCtx) {
  await c.env.DB.prepare("UPDATE members SET hide = 1 WHERE room_id = ? AND user_id = ?")
    .bind(id(c.input.roomId, "roomId"), c.session.uid)
    .run();
  return true;
}

export const setTop = (c: AuthedCtx) => setFlag(c, "top", bool(c.input.top) ? 1 : 0);
export const setHide = (c: AuthedCtx) => setFlag(c, "hide", bool(c.input.hide) ? 1 : 0);
/** In a direct chat, "shield" blocks the other person. */
export async function setShield(c: AuthedCtx) {
  const on = bool(c.input.state);
  await setFlag(c, "shield", on ? 1 : 0);
  const peer = await c.env.DB.prepare(
    "SELECT m.user_id FROM members m JOIN rooms r ON r.id = m.room_id WHERE r.id = ? AND r.type = 2 AND m.user_id <> ?",
  )
    .bind(id(c.input.roomId, "roomId"), c.session.uid)
    .first<{ user_id: number }>();
  if (peer) await setBlock(c.env, c.session.uid, peer.user_id, on);
  return true;
}
export const setNotification = (c: AuthedCtx) => {
  const type = Number(c.input.type);
  if (![0, 1, 4].includes(type)) bad("Invalid type");
  return setFlag(c, "mute", type);
};
