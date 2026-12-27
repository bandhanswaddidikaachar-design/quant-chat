/**
 * First-party account export: the signed-in user's own profile, contacts and text they wrote.
 * Read-only. It never includes other people's messages, member lists, secrets, tokens or file URLs.
 * Paged so one reply stays small enough for the free plan's CPU limit.
 */
import { limit, type AuthedCtx } from "./context";
import { bad, str } from "./http";

const PAGE = 200;
const SECTIONS = ["profile", "friends", "messages", "feeds", "channels"] as const;
type Section = (typeof SECTIONS)[number];

interface Cursor {
  section: Section;
  after: number;
}

/** Opaque to clients: base64url of "<section>:<after>". */
const encodeCursor = (c: Cursor) => Buffer.from(`${c.section}:${c.after}`).toString("base64url");

function decodeCursor(value: unknown): Cursor {
  if (value === undefined || value === "") return { section: "profile", after: 0 };
  const raw = str(value, "cursor", 64, 1);
  const [section, after] = Buffer.from(raw, "base64url").toString().split(":");
  if (!SECTIONS.includes(section as Section) || !/^\d{1,15}$/.test(after ?? "")) bad("Invalid cursor");
  return { section: section as Section, after: Number(after) };
}

/** Next position: the same section while rows remain, otherwise the next section. */
function nextCursor(section: Section, lastId: number, full: boolean): string | null {
  if (full) return encodeCursor({ section, after: lastId });
  const index = SECTIONS.indexOf(section);
  if (index === SECTIONS.length - 1) return null;
  return encodeCursor({ section: SECTIONS[index + 1], after: 0 });
}

export async function exportAccount(c: AuthedCtx): Promise<unknown> {
  const cursor = decodeCursor(c.input.cursor);
  // The budget counts whole exports, not pages: only the first page (no cursor) is charged.
  if (!c.input.cursor) await limit(c.env, c.session.uid, "export", 3, 3600_000);
  const me = c.session.uid;
  const db = c.env.DB;
  const after = cursor.after;

  if (cursor.section === "profile") {
    const row = await db
      .prepare("SELECT id, account, email, name, avatar, sex, resume, created_at FROM users WHERE id = ?1 AND status <> 2")
      .bind(me)
      .first<Record<string, unknown>>();
    return reply({ section: "profile", data: row ?? null, next: nextCursor("profile", 0, false) });
  }

  if (cursor.section === "friends") {
    const { results } = await db
      .prepare(
        `SELECT f.friend_id AS id, u.account, u.name, f.remark FROM friends f JOIN users u ON u.id = f.friend_id
         WHERE f.user_id = ?1 AND f.friend_id > ?2 ORDER BY f.friend_id LIMIT ?3`,
      )
      .bind(me, after, PAGE + 1)
      .all<{ id: number; account: string; name: string; remark: string }>();
    const rows = results.slice(0, PAGE);
    return reply({
      section: "friends",
      data: rows.map((r) => ({ uid: String(r.id), account: r.account, name: r.name, remark: r.remark })),
      next: nextCursor("friends", rows.at(-1)?.id ?? after, results.length > PAGE),
    });
  }

  if (cursor.section === "messages") {
    // Only text the caller sent, in their own chats. Quotes, mentions and other people's messages are left out.
    const { results } = await db
      .prepare(
        `SELECT m.id, m.room_id, m.type, m.body, m.created_at FROM messages m
         JOIN members me ON me.room_id = m.room_id AND me.user_id = ?1 AND m.id > me.join_msg_id
         WHERE m.sender_id = ?1 AND m.id > ?2 AND m.type = 1 AND m.recalled_by IS NULL
         ORDER BY m.id LIMIT ?3`,
      )
      .bind(me, after, PAGE + 1)
      .all<{ id: number; room_id: number; type: number; body: string; created_at: number }>();
    const rows = results.slice(0, PAGE);
    return reply({
      section: "messages",
      data: rows.map((r) => ({
        messageId: String(r.id),
        roomId: String(r.room_id),
        createTime: r.created_at,
        text: (JSON.parse(r.body) as { content?: string }).content ?? "",
      })),
      next: nextCursor("messages", rows.at(-1)?.id ?? after, results.length > PAGE),
    });
  }

  if (cursor.section === "feeds") {
    const { results } = await db
      .prepare(
        "SELECT id, content, created_at FROM feeds WHERE user_id = ?1 AND id > ?2 AND deleted_at IS NULL ORDER BY id LIMIT ?3",
      )
      .bind(me, after, PAGE + 1)
      .all<{ id: number; content: string; created_at: number }>();
    const rows = results.slice(0, PAGE);
    return reply({
      section: "feeds",
      data: rows.map((r) => ({ postId: String(r.id), createTime: r.created_at, text: r.content })),
      next: nextCursor("feeds", rows.at(-1)?.id ?? after, results.length > PAGE),
    });
  }

  // channels: only channels the caller owns, with their own posts.
  const { results } = await db
    .prepare(
      "SELECT id, handle, name, about, created_at FROM channels WHERE owner_id = ?1 AND id > ?2 AND deleted_at IS NULL ORDER BY id LIMIT ?3",
    )
    .bind(me, after, PAGE + 1)
    .all<{ id: number; handle: string; name: string; about: string; created_at: number }>();
  const rows = results.slice(0, PAGE);
  return reply({
    section: "channels",
    data: rows.map((r) => ({ channelId: String(r.id), handle: r.handle, name: r.name, about: r.about, createTime: r.created_at })),
    next: nextCursor("channels", rows.at(-1)?.id ?? after, results.length > PAGE),
  });
}

/** Keeps the envelope HuLa uses, and tells clients this is private data that must not be cached. */
/** Its own response: the same envelope as ok(), plus no-store, because it holds personal data. */
function reply(body: { section: Section; data: unknown; next: string | null }): Response {
  const envelope = {
    success: true,
    code: 200,
    msg: "ok",
    data: {
      ...body,
      scope:
        "Your own profile, friends, messages you sent, posts you wrote and channels you own. Not included: other people's messages, group member lists, files, sessions and access tokens.",
    },
  };
  return new Response(JSON.stringify(envelope), {
    headers: { "content-type": "application/json", "cache-control": "no-store, private" },
  });
}