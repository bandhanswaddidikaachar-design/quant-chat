/** Reactions, group announcements, saved stickers and forwarding. */
import { limit, type AuthedCtx } from "./context";
import { randomHex } from "./crypto";
import { roomStub, userStub } from "./env";
import { membership } from "./groups";
import { ApiError, bad, bool, id, idList, str, type Input } from "./http";
import { admitType, MESSAGE_SELECT, preview, TYPE, type MessageRow } from "./messages";

export async function mark(c: AuthedCtx) {
  await limit(c.env, c.session.uid, "mark", 30, 10_000);
  const msgId = id(c.input.msgId, "msgId");
  const markType = Number(c.input.markType);
  const actType = Number(c.input.actType);
  if (!Number.isInteger(markType) || markType < 1 || markType > 14) bad("Invalid markType");
  if (actType !== 1 && actType !== 2) bad("Invalid actType");
  const message = await c.env.DB.prepare("SELECT room_id FROM messages WHERE id = ?").bind(msgId).first<{ room_id: number }>();
  if (!message) throw new ApiError(404, "Message not found");
  const result = await roomStub(c.env, message.room_id).mark(c.session.uid, message.room_id, msgId, markType, actType);
  if (!result.ok) throw new ApiError(result.code, result.msg);
  return null;
}

interface AnnouncementRow {
  id: number;
  room_id: number;
  user_id: number;
  content: string;
  top: number;
  created_at: number;
  updated_at: number;
}

const announcement = (a: AnnouncementRow) => ({
  id: String(a.id),
  roomId: String(a.room_id),
  uid: String(a.user_id),
  content: a.content,
  top: a.top === 1,
  createTime: a.created_at,
  updateTime: a.updated_at,
});

/** The announcement, if the caller is in its group. */
async function findAnnouncement(c: AuthedCtx, value: unknown) {
  const row = await c.env.DB.prepare("SELECT * FROM announcements WHERE id = ?").bind(id(value, "id")).first<AnnouncementRow>();
  if (!row) throw new ApiError(404, "Announcement not found");
  return { row, me: await membership(c, row.room_id) };
}

const requireModerator = (role: number) => {
  if (role > 2) throw new ApiError(403, "Only the owner or an admin can manage announcements");
};

export async function announcementList(c: AuthedCtx) {
  const roomId = id(c.input.roomId, "roomId");
  await membership(c, roomId);
  const size = Math.min(50, Math.max(1, Math.trunc(Number(c.input.size) || 10)));
  const current = Math.max(1, Math.trunc(Number(c.input.current) || 1));
  const { results } = await c.env.DB.prepare(
    "SELECT * FROM announcements WHERE room_id = ? ORDER BY top DESC, id DESC LIMIT ? OFFSET ?",
  )
    .bind(roomId, size, (current - 1) * size)
    .all<AnnouncementRow>();
  const total = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM announcements WHERE room_id = ?").bind(roomId).first<{ n: number }>();
  return { records: results.map(announcement), total: String(total!.n), size: String(size), current: String(current) };
}

export async function announcementDetail(c: AuthedCtx) {
  const { row } = await findAnnouncement(c, c.input.announcementId);
  return announcement(row);
}

export async function pushAnnouncement(c: AuthedCtx) {
  await limit(c.env, c.session.uid, "announce", 20, 3600_000);
  const roomId = id(c.input.roomId, "roomId");
  requireModerator((await membership(c, roomId)).role);
  const now = Date.now();
  await c.env.DB.prepare(
    "INSERT INTO announcements (room_id, user_id, content, top, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
  )
    .bind(roomId, c.session.uid, str(c.input.content, "content", 600, 1), bool(c.input.top) ? 1 : 0, now, now)
    .run();
  return true;
}

export async function editAnnouncement(c: AuthedCtx) {
  const { row, me } = await findAnnouncement(c, c.input.id);
  requireModerator(me.role);
  await c.env.DB.prepare("UPDATE announcements SET content = ?, top = ?, updated_at = ? WHERE id = ?")
    .bind(str(c.input.content, "content", 600, 1), bool(c.input.top) ? 1 : 0, Date.now(), row.id)
    .run();
  return true;
}

export async function deleteAnnouncement(c: AuthedCtx) {
  const { row, me } = await findAnnouncement(c, c.input.id);
  requireModerator(me.role);
  await c.env.DB.prepare("DELETE FROM announcements WHERE id = ?").bind(row.id).run();
  return true;
}

export async function emojiList(c: AuthedCtx) {
  const { results } = await c.env.DB.prepare("SELECT id, url FROM emojis WHERE user_id = ? ORDER BY id DESC")
    .bind(c.session.uid)
    .all<{ id: number; url: string }>();
  return results.map((e) => ({ id: String(e.id), expressionUrl: e.url }));
}

export async function addEmoji(c: AuthedCtx) {
  const url = str(c.input.expressionUrl, "expressionUrl", 512, 1);
  if (!url.startsWith(`${c.origin}/files/`)) bad("Invalid expressionUrl");
  const count = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM emojis WHERE user_id = ?").bind(c.session.uid).first<{ n: number }>();
  if (count!.n >= 200) bad("You can save up to 200 stickers");
  const row = await c.env.DB.prepare(
    "INSERT INTO emojis (user_id, url) VALUES (?, ?) ON CONFLICT(user_id, url) DO UPDATE SET url = excluded.url RETURNING id",
  )
    .bind(c.session.uid, url)
    .first<{ id: number }>();
  return { id: String(row!.id) };
}

export async function deleteEmoji(c: AuthedCtx) {
  await c.env.DB.prepare("DELETE FROM emojis WHERE id = ? AND user_id = ?").bind(id(c.input.id, "id"), c.session.uid).run();
  return null;
}

const MERGED = 9;
const FORWARD_MAX = 30;
const FANOUT_PER_MINUTE = 1000;

/** type 1 forwards each message on its own; type 2 sends one "chat history" message. */
export async function forward(c: AuthedCtx) {
  await limit(c.env, c.session.uid, "forward", 10, 60_000);
  const me = c.session.uid;
  const fromRoomId = id(c.input.fromRoomId, "fromRoomId");
  const mode = Number(c.input.type);
  if (mode !== 1 && mode !== 2) bad("Invalid type");
  const roomIds = idList(c.input.roomIds, "roomIds", 10);
  const messageIds = idList(c.input.messageIds, "messageIds", FORWARD_MAX);
  if (!roomIds.length || !messageIds.length) bad("Choose messages and chats");
  if (roomIds.length * (mode === 1 ? messageIds.length : 1) > FORWARD_MAX) bad("Too many messages to forward at once");

  const { results: rows } = await c.env.DB.prepare(
    `${MESSAGE_SELECT} JOIN members me ON me.room_id = m.room_id AND me.user_id = ?1 AND m.id > me.join_msg_id
     WHERE m.room_id = ?2 AND m.recalled_by IS NULL AND m.id IN (SELECT value FROM json_each(?3)) ORDER BY m.id`,
  )
    .bind(me, fromRoomId, JSON.stringify(messageIds))
    .all<MessageRow>();
  if (rows.length !== messageIds.length) throw new ApiError(403, "Message not found");
  // Forwarding copies stored bodies, so it must not carry a type that new messages can no longer create.
  for (const row of rows) admitType(row.type);

  const outgoing =
    mode === 1
      ? rows.map((row) => {
          // Quotes and mentions belong to the source chat.
          const { reply: _reply, replyMsgId: _replyMsgId, atUidList: _atUidList, ...body } = JSON.parse(row.body) as Input;
          return { type: row.type, body };
        })
      : [
          {
            type: MERGED,
            body: {
              body: rows.map((row) => ({ uid: String(row.sender_id), messageId: String(row.id) })),
              content: rows.map((row) => `${row.sender_name}: ${preview(row.type, row.body, false)}`),
            } as Input,
          },
        ];
  if (outgoing.some((m) => m.type === TYPE.recalled)) bad("Cannot forward this message");

  // Budget by deliveries, not requests: one forward can reach many people many times.
  const members = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM members WHERE room_id IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify(roomIds))
    .first<{ n: number }>();
  if (!(await userStub(c.env, me).hit("forward-fanout", FANOUT_PER_MINUTE, 60_000, members!.n * outgoing.length))) {
    throw new ApiError(429, "Too many messages to forward at once, try again later");
  }

  for (const roomId of roomIds) {
    for (const message of outgoing) {
      const result = await roomStub(c.env, roomId).send({
        uid: me,
        roomId,
        clientId: c.session.clientId,
        clientMsgId: `F${randomHex(12)}`,
        ...message,
      });
      if (!result.ok) throw new ApiError(result.code, result.msg);
    }
  }
  return null;
}
