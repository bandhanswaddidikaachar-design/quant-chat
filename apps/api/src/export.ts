/**
 * First-party account export, minimal: the signed-in user's own profile and the plain text they wrote.
 * Read-only. No other people's identifiers, names or messages; no contacts, posts, channels, files,
 * sessions or tokens. Paged so one reply stays small enough for the free plan's CPU limit.
 */
import { limit, type AuthedCtx } from "./context";
import { bad, str } from "./http";

const PAGE = 100;
/** A reply above this size is refused rather than sent, so a page can't grow past the Worker's memory. */
const MAX_BYTES = 256 * 1024;
const SECTIONS = ["profile", "messages"] as const;
type Section = (typeof SECTIONS)[number];

interface Cursor {
  section: Section;
  after: number;
}

const encodeCursor = (c: Cursor) => Buffer.from(`${c.section}:${c.after}`).toString("base64url");

/** Only a cursor this server issued can continue an export. Anything else is refused. */
function decodeCursor(value: unknown): Cursor {
  if (value === undefined || value === "") return { section: "profile", after: 0 };
  const raw = str(value, "cursor", 64, 1);
  const [section, after] = Buffer.from(raw, "base64url").toString().split(":");
  if (!SECTIONS.includes(section as Section) || !/^\d{1,15}$/.test(after ?? "")) bad("Invalid cursor");
  return { section: section as Section, after: Number(after) };
}

const NOT_INCLUDED =
  "Only your profile and the text you wrote. Not included: other people's names, accounts, messages or contacts; " +
  "posts, channels, files, sessions and access tokens.";

/** Same envelope as the rest of the API, with no-store on every reply, errors included. */
function reply(status: number, msg: string, data: unknown): Response {
  const text = JSON.stringify({ success: status === 200, code: status, msg, data });
  return new Response(text, {
    status: 200,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store, private",
      "x-content-type-options": "nosniff",
    },
  });
}

export async function exportAccount(c: AuthedCtx): Promise<Response> {
  // Off unless EXPORT_ENABLED is exactly "1". Checked before any database work, so a disabled export touches nothing.
  if ((c.env as { EXPORT_ENABLED?: string }).EXPORT_ENABLED !== "1") {
    return reply(404, "Not found", null);
  }
  let cursor: Cursor;
  try {
    cursor = decodeCursor(c.input.cursor);
  } catch {
    return reply(400, "Invalid cursor", null);
  }
  // Every section read is charged, whatever cursor the client sends. A cursor is just base64, so it cannot
  // be trusted to mean "this is a continuation". A full export reads two sections, so the budget is per read.
  await limit(c.env, c.session.uid, "export", 6, 3600_000);
  const me = c.session.uid;
  const db = c.env.DB;

  if (cursor.section === "profile") {
    const row = await db
      .prepare("SELECT id, account, name, avatar, sex, resume, created_at FROM users WHERE id = ?1 AND status <> 2")
      .bind(me)
      .first<Record<string, unknown>>();
    return page({ section: "profile", data: row ?? null, next: encodeCursor({ section: "messages", after: 0 }), more: false });
  }

  // messages: text the caller sent in rooms they belong to. Quotes, mentions and recalled text are left out.
  const { results } = await db
    .prepare(
      `SELECT m.id, m.room_id, m.body, m.created_at FROM messages m
       JOIN members me ON me.room_id = m.room_id AND me.user_id = ?1 AND m.id > me.join_msg_id
       WHERE m.sender_id = ?1 AND m.id > ?2 AND m.type = 1 AND m.recalled_by IS NULL
       ORDER BY m.id LIMIT ?3`,
    )
    .bind(me, cursor.after, PAGE + 1)
    .all<{ id: number; room_id: number; body: string; created_at: number }>();
  const rows = results.slice(0, PAGE);
  const more = results.length > PAGE;
  return page({
    section: "messages",
    data: rows.map((r) => ({
      messageId: String(r.id),
      roomId: String(r.room_id),
      createTime: r.created_at,
      text: (JSON.parse(r.body) as { content?: string }).content ?? "",
    })),
    next: more ? encodeCursor({ section: "messages", after: rows.at(-1)!.id }) : null,
    more,
  });
}

function page(body: { section: Section; data: unknown; next: string | null; more: boolean }): Response {
  const full = { ...body, scope: NOT_INCLUDED };
  const text = JSON.stringify({ success: true, code: 200, msg: "ok", data: full });
  if (new TextEncoder().encode(text).length > MAX_BYTES) return reply(413, "Export page too large", null);
  return reply(200, "ok", full);
}
