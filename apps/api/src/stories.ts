/** Stories: visible to the author's friends for 24 hours, then removed with their files. The author sees who viewed. */
import { limit, type AuthedCtx, type Ctx } from "./context";
import { userStub, type Env } from "./env";
import { blocked } from "./feeds";
import { ApiError, bad, id, str } from "./http";
import { withdrawKey } from "./safety";

export const STORY_TTL_MS = 24 * 3600_000;

/** SQL condition: viewer ?1 may see story `s` at time ?2. */
const VISIBLE = `s.deleted_at IS NULL AND s.expires_at > ?2 AND (s.user_id = ?1 OR (
  EXISTS (SELECT 1 FROM friends WHERE user_id = ?1 AND friend_id = s.user_id)
  AND NOT ${blocked("?1", "s.user_id")}
  AND EXISTS (SELECT 1 FROM users WHERE id = s.user_id AND status = 0)))`;

interface StoryRow {
  id: number;
  user_id: number;
  content: string;
  media_type: number;
  media_key: string | null;
  origin: string;
  created_at: number;
  expires_at: number;
  name: string;
  avatar: string;
  viewed: number;
  views: number;
}

const SELECT = `SELECT s.*, u.name, u.avatar,
    EXISTS (SELECT 1 FROM story_views WHERE story_id = s.id AND user_id = ?1) AS viewed,
    (SELECT COUNT(*) FROM story_views WHERE story_id = s.id) AS views
  FROM stories s JOIN users u ON u.id = s.user_id WHERE ${VISIBLE}`;

const present = (c: AuthedCtx, s: StoryRow) => ({
  storyId: String(s.id),
  content: s.content,
  mediaType: s.media_type,
  url: s.media_key && `${s.origin}/files/${s.media_key}`,
  createTime: s.created_at,
  expireTime: s.expires_at,
  viewed: s.user_id === c.session.uid || s.viewed === 1,
  // Only the author learns how many people looked.
  viewCount: s.user_id === c.session.uid ? s.views : null,
});

export async function publishStory(c: AuthedCtx) {
  await limit(c.env, c.session.uid, "story", 20, STORY_TTL_MS);
  const content = str(c.input.content, "content", 500);
  const mediaType = Number(c.input.mediaType ?? 0);
  if (![0, 1, 2].includes(mediaType)) bad("Invalid mediaType");
  let key: string | null = null;
  if (mediaType === 0) {
    if (!content.trim()) bad("Write something first");
  } else {
    const url = str(c.input.url, "url", 512, 1);
    // Its own folder, so the file can be deleted at expiry without breaking a chat or a Moment.
    const folder = `${c.origin}/files/story/${c.session.uid}/`;
    if (!url.startsWith(folder) || !/^[a-zA-Z0-9.]+$/.test(url.slice(folder.length))) bad("Upload the file with scene=story");
    key = url.slice(`${c.origin}/files/`.length);
  }
  const now = Date.now();
  const row = await c.env.DB.prepare(
    "INSERT INTO stories (user_id, content, media_type, media_key, origin, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id",
  )
    .bind(c.session.uid, content, mediaType, key, c.origin, now, now + STORY_TTL_MS)
    .first<{ id: number }>();
  await userStub(c.env, c.session.uid).scheduleStoryCleanup(c.session.uid, now + STORY_TTL_MS);
  return { storyId: String(row!.id), expireTime: now + STORY_TTL_MS };
}

/** Everyone's live stories, grouped by author: yourself first, then unseen ones, then the most recent. */
export async function storyFeed(c: AuthedCtx) {
  // Newest first so the limit drops the oldest, then back to reading order.
  const { results } = await c.env.DB.prepare(`${SELECT} ORDER BY s.id DESC LIMIT 1000`).bind(c.session.uid, Date.now()).all<StoryRow>();
  results.reverse();
  const authors = new Map<number, { uid: string; userName: string; userAvatar: string; stories: ReturnType<typeof present>[] }>();
  for (const s of results) {
    let author = authors.get(s.user_id);
    if (!author) authors.set(s.user_id, (author = { uid: String(s.user_id), userName: s.name, userAvatar: s.avatar, stories: [] }));
    author.stories.push(present(c, s));
  }
  const rank = (a: { uid: string; stories: ReturnType<typeof present>[] }) =>
    a.uid === String(c.session.uid) ? 2 : a.stories.some((s) => !s.viewed) ? 1 : 0;
  return [...authors.values()]
    .sort((a, b) => rank(b) - rank(a) || b.stories.at(-1)!.createTime - a.stories.at(-1)!.createTime)
    .map((a) => ({ ...a, hasUnviewed: a.stories.some((s) => !s.viewed) }));
}

async function visible(c: AuthedCtx, value: unknown): Promise<StoryRow> {
  const row = await c.env.DB.prepare(`${SELECT} AND s.id = ?3`)
    .bind(c.session.uid, Date.now(), id(value, "storyId"))
    .first<StoryRow>();
  if (!row) throw new ApiError(404, "Story not found");
  return row;
}

export async function viewStory(c: AuthedCtx) {
  const story = await visible(c, c.input.storyId);
  if (story.user_id !== c.session.uid) {
    await c.env.DB.prepare("INSERT OR IGNORE INTO story_views (story_id, user_id, viewed_at) VALUES (?, ?, ?)")
      .bind(story.id, c.session.uid, Date.now())
      .run();
  }
  return true;
}

export async function storyViewers(c: AuthedCtx) {
  const story = await visible(c, c.input.storyId);
  if (story.user_id !== c.session.uid) throw new ApiError(403, "Only the author can see who viewed");
  const { results } = await c.env.DB.prepare(
    `SELECT u.id, u.name, u.avatar, v.viewed_at FROM story_views v JOIN users u ON u.id = v.user_id
     WHERE v.story_id = ?1 AND NOT ${blocked("?2", "v.user_id")} ORDER BY v.viewed_at DESC`,
  )
    .bind(story.id, c.session.uid)
    .all<{ id: number; name: string; avatar: string; viewed_at: number }>();
  return results.map((r) => ({ uid: String(r.id), userName: r.name, userAvatar: r.avatar, viewTime: r.viewed_at }));
}

/** Deletes the file, or keeps a private copy when someone reported the story. */
async function dropFile(env: Env, story: { id: number; media_key: string | null }): Promise<void> {
  if (!story.media_key) return;
  const reported = await env.DB.prepare("SELECT 1 FROM reports WHERE target_type = 'story' AND target_id = ?").bind(story.id).first();
  if (reported) await withdrawKey(env, story.media_key);
  else await env.MEDIA.delete(story.media_key);
  await env.DB.prepare("UPDATE stories SET media_key = NULL WHERE id = ?").bind(story.id).run();
}

/** Removes a user's expired stories, or all of them. Returns when the next one expires. */
export async function cleanUpStories(env: Env, uid: number, all = false): Promise<number | null> {
  const cutoff = all ? Number.MAX_SAFE_INTEGER : Date.now();
  const { results } = await env.DB.prepare(
    "SELECT id, media_key FROM stories WHERE user_id = ? AND (expires_at <= ? OR deleted_at IS NOT NULL) AND (media_key IS NOT NULL OR deleted_at IS NULL)",
  )
    .bind(uid, cutoff)
    .all<{ id: number; media_key: string | null }>();
  for (const story of results) {
    await dropFile(env, story);
    await env.DB.batch([
      env.DB.prepare("UPDATE stories SET content = '', deleted_at = COALESCE(deleted_at, ?) WHERE id = ?").bind(Date.now(), story.id),
      env.DB.prepare("DELETE FROM story_views WHERE story_id = ?").bind(story.id),
    ]);
  }
  const next = await env.DB.prepare("SELECT MIN(expires_at) AS at FROM stories WHERE user_id = ? AND deleted_at IS NULL")
    .bind(uid)
    .first<{ at: number | null }>();
  return next!.at;
}

export async function deleteStory(c: AuthedCtx) {
  const row = await c.env.DB.prepare(
    "UPDATE stories SET deleted_at = ? WHERE id = ? AND user_id = ? AND deleted_at IS NULL RETURNING id, media_key",
  )
    .bind(Date.now(), id(c.input.storyId, "storyId"), c.session.uid)
    .first<{ id: number; media_key: string | null }>();
  if (!row) throw new ApiError(404, "Story not found");
  await dropFile(c.env, row);
  return true;
}

/** What a reporter saw, or null if they cannot see it. */
export async function storySnapshot(c: AuthedCtx, targetId: number): Promise<unknown> {
  return c.env.DB.prepare(`${SELECT} AND s.id = ?3`).bind(c.session.uid, Date.now(), targetId).first();
}

export async function adminRemoveStory(c: Ctx) {
  const storyId = id(c.input.storyId, "storyId");
  const row = await c.env.DB.prepare("SELECT * FROM stories WHERE id = ?").bind(storyId).first<StoryRow>();
  if (!row) throw new ApiError(404, "Story not found");
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO removed_content (target_type, target_id, content, removed_at) VALUES ('story', ?, ?, ?)").bind(
      storyId,
      JSON.stringify(row),
      Date.now(),
    ),
    c.env.DB.prepare("UPDATE stories SET deleted_at = ?, media_key = NULL WHERE id = ?").bind(Date.now(), storyId),
  ]);
  if (row.media_key) await withdrawKey(c.env, row.media_key);
  return true;
}
