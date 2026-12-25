import { DurableObject } from "cloudflare:workers";
import { callFrame, callTimeout } from "../calls";
import { userStub, type Env } from "../env";
import { describeError } from "../log";
import { blockedBetween } from "../safety";
import { marksFor, MESSAGE_SELECT, TYPE, wire, type MessageRow } from "../messages";

const RECALL_WINDOW_MS = 2 * 60 * 1000;

export type RoomResult<T> = { ok: true; data: T } | { ok: false; code: number; msg: string };

interface Member {
  user_id: number;
  role: number;
  shield: number;
  join_msg_id: number;
}

export interface SendInput {
  uid: number;
  roomId: number;
  clientId: string;
  clientMsgId: string;
  type: number;
  body: Record<string, unknown>;
}

const no = <T>(code: number, msg: string): RoomResult<T> => ({ ok: false, code, msg });

/** One per room. Serialises writes so every member sees one order, and enforces membership. */
export class RoomDO extends DurableObject<Env> {
  private queue: Promise<unknown> = Promise.resolve();

  private serialise<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async members(roomId: number): Promise<{ type: number; list: Member[] } | null> {
    const room = await this.env.DB.prepare("SELECT type FROM rooms WHERE id = ? AND dissolved_at IS NULL")
      .bind(roomId)
      .first<{ type: number }>();
    if (!room) return null;
    const { results } = await this.env.DB.prepare("SELECT user_id, role, shield, join_msg_id FROM members WHERE room_id = ?")
      .bind(roomId)
      .all<Member>();
    return { type: room.type, list: results };
  }

  private load(msgId: number) {
    return this.env.DB.prepare(`${MESSAGE_SELECT} WHERE m.id = ?`).bind(msgId).first<MessageRow>();
  }

  send(input: SendInput): Promise<RoomResult<ReturnType<typeof wire>>> {
    return this.serialise(async () => {
      const room = await this.members(input.roomId);
      const me = room?.list.find((m) => m.user_id === input.uid);
      if (!room || !me) return no(403, "You are not in this chat");
      if (room.type === 2) {
        const peer = room.list.find((m) => m.user_id !== input.uid);
        const friend = await this.env.DB.prepare("SELECT 1 FROM friends WHERE user_id = ? AND friend_id = ?")
          .bind(input.uid, peer?.user_id ?? 0)
          .first();
        if (!friend) return no(403, "You are not friends");
        if (await blockedBetween(this.env.DB, input.uid, peer!.user_id)) return no(403, "Message not delivered: this chat is blocked");
      }

      // A retry of the same client message id returns the stored message.
      const existing = await this.env.DB.prepare(
        "SELECT id FROM messages WHERE sender_id = ? AND room_id = ? AND client_msg_id = ?",
      )
        .bind(input.uid, input.roomId, input.clientMsgId)
        .first<{ id: number }>();

      let msgId = existing?.id;
      if (!msgId) {
        const body = { ...input.body };
        if (body.replyMsgId) {
          const target = await this.load(Number(body.replyMsgId));
          if (!target || target.room_id !== input.roomId || target.id <= me.join_msg_id) return no(400, "Invalid replyMsgId");
          const quoted = wire(target, input.uid);
          body.reply = {
            id: quoted.message.id,
            uid: quoted.fromUser.uid,
            username: quoted.fromUser.nickname,
            type: quoted.message.type,
          body: quoted.message.body.content ?? "",
            canCallback: 0,
            gapCount: 0,
          };
        }
        const now = Date.now();
        const [inserted] = await this.env.DB.batch<{ id: number }>([
          this.env.DB.prepare(
            "INSERT INTO messages (room_id, sender_id, client_msg_id, type, body, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id",
          ).bind(input.roomId, input.uid, input.clientMsgId, input.type, JSON.stringify(body), now),
          this.env.DB.prepare("UPDATE rooms SET active_at = ? WHERE id = ?").bind(now, input.roomId),
          this.env.DB.prepare("UPDATE members SET hide = 0 WHERE room_id = ? AND hide = 1").bind(input.roomId),
        ]);
        msgId = inserted.results[0].id;
      }

      const row = (await this.load(msgId))!;
      // Runs again on a retry: UserDO ignores duplicates, and a first attempt may have died mid fan-out.
      const recipients = room.list.filter((m) => m.user_id === input.uid || !(room.type === 2 && m.shield));
      await this.fanOut(recipients, (m) =>
        userStub(this.env, m.user_id).deliver(
          row.id,
          JSON.stringify(wire(row, m.user_id)),
          m.user_id === input.uid ? input.clientId : undefined,
        ),
      );
      return { ok: true, data: wire(row, input.uid) };
    });
  }

  recall(uid: number, roomId: number, msgId: number): Promise<RoomResult<null>> {
    return this.serialise(async () => {
      const room = await this.members(roomId);
      const me = room?.list.find((m) => m.user_id === uid);
      if (!room || !me) return no(403, "You are not in this chat");
      const row = await this.load(msgId);
      if (!row || row.room_id !== roomId || row.id <= me.join_msg_id) return no(404, "Message not found");
      if (row.recalled_by !== null) return { ok: true, data: null };
      const moderator = room.type === 1 && me.role <= 2;
      if (!moderator) {
        if (row.sender_id !== uid) return no(403, "You cannot recall this message");
        if (Date.now() - row.created_at > RECALL_WINDOW_MS) return no(403, "The recall time limit has passed");
      }
      await this.redact(roomId, msgId, uid, room.list);
      return { ok: true, data: null };
    });
  }

  /** Operator takedown, stored as recalled by user 0. */
  remove(roomId: number, msgId: number): Promise<void> {
    return this.serialise(async () => {
      const room = await this.members(roomId);
      await this.redact(roomId, msgId, 0, room?.list ?? []);
    });
  }

  private async redact(roomId: number, msgId: number, by: number, members: Member[]): Promise<void> {
    await this.env.DB.batch([
      this.env.DB.prepare("UPDATE messages SET type = ?, body = '{}', recalled_by = ? WHERE id = ?").bind(TYPE.recalled, by, msgId),
      // Replies keep a copy of the quoted text.
      this.env.DB.prepare(
        "UPDATE messages SET body = json_set(body, '$.reply.body', '') WHERE room_id = ? AND json_extract(body, '$.replyMsgId') = ?",
      ).bind(roomId, String(msgId)),
      this.env.DB.prepare("DELETE FROM marks WHERE msg_id = ?").bind(msgId),
    ]);
    const data = { msgId: String(msgId), roomId: String(roomId), recallUid: String(by) };
    await this.fanOut(members, (m) => userStub(this.env, m.user_id).recall(msgId, data));
  }

  mark(uid: number, roomId: number, msgId: number, markType: number, actType: number): Promise<RoomResult<null>> {
    return this.serialise(async () => {
      const room = await this.members(roomId);
      const me = room?.list.find((m) => m.user_id === uid);
      if (!room || !me) return no(403, "You are not in this chat");
      const peer = room.type === 2 ? room.list.find((m) => m.user_id !== uid) : undefined;
      if (peer && (await blockedBetween(this.env.DB, uid, peer.user_id))) return no(403, "This chat is blocked");
      const row = await this.load(msgId);
      if (!row || row.room_id !== roomId || row.id <= me.join_msg_id || row.recalled_by !== null) {
        return no(404, "Message not found");
      }
      const change = await this.env.DB.prepare(
        actType === 1
          ? "INSERT OR IGNORE INTO marks (msg_id, user_id, type) VALUES (?, ?, ?)"
          : "DELETE FROM marks WHERE msg_id = ? AND user_id = ? AND type = ?",
      )
        .bind(msgId, uid, markType)
        .run();
      if (change.meta.changes === 0) return { ok: true, data: null };
      const count = (await marksFor(this.env.DB, [msgId], uid)).get(msgId)?.[String(markType)]?.count ?? 0;
      const data = { markList: [{ uid: String(uid), msgId: String(msgId), markType, markCount: count, actType }] };
      await this.fanOut(room.list, (m) => userStub(this.env, m.user_id).notify("msgMarkItem", data));
      return { ok: true, data: null };
    });
  }

  call(roomId: number, uid: number, type: number, data: Record<string, unknown>): Promise<void> {
    return this.serialise(() => callFrame(this.ctx.storage, this.env, roomId, uid, type, data));
  }

  async alarm(): Promise<void> {
    await this.serialise(() => callTimeout(this.ctx.storage, this.env));
  }

  private async fanOut(members: Member[], call: (m: Member) => Promise<unknown>): Promise<void> {
    for (let i = 0; i < members.length; i += 50) {
      const results = await Promise.allSettled(members.slice(i, i + 50).map(call));
      for (const r of results) if (r.status === "rejected") console.error(JSON.stringify({ event: "fan-out-failed", ...describeError(r.reason) }));
    }
  }
}
