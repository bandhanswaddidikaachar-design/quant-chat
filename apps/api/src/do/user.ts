import { DurableObject } from "cloudflare:workers";
import { CALL_REQUEST, CALL_RESPONSE, CALL_SIGNAL } from "../calls";
import { roomStub, type Env } from "../env";
import { cleanUpStories } from "../stories";
import { createLimiter } from "./limiter";

const INBOX_MAX = 1000;
const INBOX_TTL_MS = 14 * 24 * 3600 * 1000;
const MAX_SOCKETS = 8;

interface Attachment {
  uid: number;
  clientId: string;
  sid: number;
}

/**
 * One per user. Holds the user's hibernatable sockets (one per device), an inbox of
 * recent messages and, per device, the highest inbox sequence it has acknowledged.
 */
export class UserDO extends DurableObject<Env> {
  private sql: SqlStorage;
  private limiter: ReturnType<typeof createLimiter>;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.limiter = createLimiter(this.sql);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS inbox (
      seq INTEGER PRIMARY KEY AUTOINCREMENT, msg_id INTEGER NOT NULL UNIQUE, payload TEXT NOT NULL, created_at INTEGER NOT NULL)`);
    this.sql.exec("CREATE TABLE IF NOT EXISTS cursors (client_id TEXT PRIMARY KEY, acked INTEGER NOT NULL)");
    // Answered without waking the object. HuLa sends exactly this frame and expects type 3 once it has seen one.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"type":"2"}', '{"type":"3","timestamp":0}'));
  }

  /** WebSocket upgrade. The Worker has already authenticated the token and set these headers. */
  async fetch(request: Request): Promise<Response> {
    const uid = Number(request.headers.get("x-uid"));
    const sid = Number(request.headers.get("x-sid"));
    const clientId = request.headers.get("x-client-id") ?? "";

    for (const old of this.ctx.getWebSockets(clientId)) old.close(4000, "replaced");
    const open = this.ctx.getWebSockets().filter((ws) => ws.readyState === WebSocket.OPEN);
    if (open.length >= MAX_SOCKETS) open[0].close(4000, "too many devices");

    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server, [clientId]);
    server.serializeAttachment({ uid, clientId, sid } satisfies Attachment);
    this.replay(server, clientId);
    await this.env.DB.prepare("UPDATE users SET online = 1, last_seen_at = ? WHERE id = ?").bind(Date.now(), uid).run();
    return new Response(null, { status: 101, webSocket: client });
  }

  private replay(ws: WebSocket, clientId: string): void {
    const cursor = this.sql.exec<{ acked: number }>("SELECT acked FROM cursors WHERE client_id = ?", clientId).toArray()[0];
    if (!cursor) {
      // New device: it loads history over HTTP, so start at the head of the inbox.
      this.sql.exec("INSERT INTO cursors (client_id, acked) SELECT ?, COALESCE(MAX(seq), 0) FROM inbox", clientId);
      return;
    }
    for (const row of this.sql.exec<{ payload: string }>("SELECT payload FROM inbox WHERE seq > ? ORDER BY seq", cursor.acked)) {
      ws.send(`{"type":"receiveMessage","data":${row.payload}}`);
    }
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== "string" || message.length > 64 * 1024) return;
    let frame: { type?: unknown; data?: Record<string, unknown> };
    try {
      frame = JSON.parse(message);
    } catch {
      return;
    }
    const type = Number(frame?.type);
    if (type === CALL_REQUEST || type === CALL_RESPONSE || type === CALL_SIGNAL) {
      const data = frame.data;
      const roomId = Number(data?.roomId);
      if (!data || !Number.isSafeInteger(roomId) || roomId <= 0) return;
      const allowed =
        type === CALL_REQUEST ? this.hit("call", 10, 60_000) : this.hit("call-frames", 200, 10_000);
      if (!allowed) return;
      const { uid } = ws.deserializeAttachment() as Attachment;
      await roomStub(this.env, roomId).call(roomId, uid, type, data);
      return;
    }
    // ACK. Delivery on one socket is in inbox order, so acknowledging one entry covers the earlier ones.
    if (String(frame?.type) === "15") {
      const msgId = Number(frame.data?.msgId);
      if (!Number.isSafeInteger(msgId)) return;
      const { clientId } = ws.deserializeAttachment() as Attachment;
      this.sql.exec(
        "UPDATE cursors SET acked = MAX(acked, COALESCE((SELECT seq FROM inbox WHERE msg_id = ?), 0)) WHERE client_id = ?",
        msgId,
        clientId,
      );
    }
  }

  async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, "closed");
    } catch {
      // already closed
    }
    await this.markOfflineIfIdle(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.markOfflineIfIdle(ws);
  }

  private async markOfflineIfIdle(closing: WebSocket): Promise<void> {
    if (this.ctx.getWebSockets().some((ws) => ws !== closing && ws.readyState === WebSocket.OPEN)) return;
    const { uid } = closing.deserializeAttachment() as Attachment;
    await this.env.DB.prepare("UPDATE users SET online = 0, last_seen_at = ? WHERE id = ?").bind(Date.now(), uid).run();
  }

  private send(frame: string, excludeClientId?: string): void {
    for (const ws of this.ctx.getWebSockets()) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      if (excludeClientId && (ws.deserializeAttachment() as Attachment).clientId === excludeClientId) continue;
      ws.send(frame);
    }
  }

  /** Stores a message for every device and pushes it to connected ones. Repeat calls are ignored. */
  deliver(msgId: number, payload: string, excludeClientId?: string): void {
    const now = Date.now();
    const inserted = this.sql
      .exec("INSERT OR IGNORE INTO inbox (msg_id, payload, created_at) VALUES (?, ?, ?) RETURNING seq", msgId, payload, now)
      .toArray();
    if (inserted.length === 0) return;
    this.sql.exec(
      "DELETE FROM inbox WHERE created_at < ? OR seq <= (SELECT MAX(seq) FROM inbox) - ?",
      now - INBOX_TTL_MS,
      INBOX_MAX,
    );
    this.send(`{"type":"receiveMessage","data":${payload}}`, excludeClientId);
  }

  notify(type: string, data: unknown): void {
    this.send(JSON.stringify({ type, data }));
  }

  /** Drops the stored copy so a reconnecting device never receives recalled content. */
  recall(msgId: number, data: unknown): void {
    this.sql.exec("DELETE FROM inbox WHERE msg_id = ?", msgId);
    this.sql.exec(
      "UPDATE inbox SET payload = json_set(payload, '$.message.body.reply.body', '') WHERE json_extract(payload, '$.message.body.reply.id') = ?",
      String(msgId),
    );
    this.notify("msgRecall", data);
  }

  disconnect(sid?: number): void {
    for (const ws of this.ctx.getWebSockets()) {
      if (sid === undefined || (ws.deserializeAttachment() as Attachment).sid === sid) ws.close(4001, "signed out");
    }
  }

  async scheduleStoryCleanup(uid: number, at: number): Promise<void> {
    await this.ctx.storage.put("storyOwner", uid);
    const current = await this.ctx.storage.getAlarm();
    if (current === null || at < current) await this.ctx.storage.setAlarm(at);
  }

  async alarm(): Promise<void> {
    const uid = await this.ctx.storage.get<number>("storyOwner");
    if (!uid) return;
    const next = await cleanUpStories(this.env, uid);
    if (next !== null) await this.ctx.storage.setAlarm(next);
  }

  /** Account deletion. */
  wipe(): void {
    this.disconnect();
    this.sql.exec("DELETE FROM inbox");
    this.sql.exec("DELETE FROM cursors");
  }

  hit(bucket: string, limit: number, windowMs: number, cost = 1): boolean {
    return this.limiter(bucket, limit, windowMs, cost);
  }
}
