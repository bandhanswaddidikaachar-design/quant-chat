/**
 * Channels and Official Accounts: one owner publishes, anyone signed in can find and follow.
 * "verified" is set only by the operator. Followers are not pushed to; clients show unread counts.
 */
import { limit, type AuthedCtx, type Ctx } from "./context";
import { blocked, postMedia } from "./feeds";
import { ApiError, bad, id, str } from "./http";
import { withdrawFile } from "./safety";
import { avatarValue } from "./users";

const KINDS = ["channel", "official"];
const MAX_OWNED = 5;
/** Words that would let a channel pass itself off as the operator. */
const RESERVED = /quantchat|quantrinity|official|admin|support/i;
const BRAND = /quantchat|quantrinity/i;

/** SQL condition: viewer ?1 may see channel `ch`. */
const VISIBLE = `ch.deleted_at IS NULL AND (ch.owner_id = ?1 OR (NOT ${blocked("?1", "ch.owner_id")}
  AND EXISTS (SELECT 1 FROM users WHERE id = ch.owner_id AND status = 0)))`;

const SELECT = `SELECT ch.*, f.user_id IS NOT NULL AS following,
    (SELECT COUNT(*) FROM channel_follows WHERE channel_id = ch.id) AS followers,
    (SELECT COUNT(*) FROM channel_posts p WHERE p.channel_id = ch.id AND p.deleted_at IS NULL AND p.id > f.last_read_post_id) AS unread
  FROM channels ch LEFT JOIN channel_follows f ON f.channel_id = ch.id AND f.user_id = ?1
  WHERE ${VISIBLE}`;

interface ChannelRow {
  id: number;
  owner_id: number;
  kind: string;
  handle: string;
  name: string;
  about: string;
  avatar: string;
  verified: number;
  last_post_at: number | null;
  following: number;
  followers: number;
  unread: number;
}

interface PostRow {
  id: number;
  channel_id: number;
  content: string;
  media_type: number;
  media: string;
  created_at: number;
}

const present = (c: AuthedCtx, r: ChannelRow) => ({
  channelId: String(r.id),
  kind: r.kind,
  handle: r.handle,
  name: r.name,
  about: r.about,
  avatar: r.avatar,
  verified: r.verified === 1,
  followerCount: r.followers,
  isFollowing: r.following === 1,
  isOwner: r.owner_id === c.session.uid,
  unreadCount: r.unread,
  lastPostTime: r.last_post_at,
});

const presentPost = (p: PostRow) => ({
  postId: String(p.id),
  channelId: String(p.channel_id),
  content: p.content,
  mediaType: p.media_type,
  urls: JSON.parse(p.media) as string[],
  createTime: p.created_at,
});

async function visible(c: AuthedCtx, value: unknown): Promise<ChannelRow> {
  const row = await c.env.DB.prepare(`${SELECT} AND ch.id = ?2`).bind(c.session.uid, id(value, "channelId")).first<ChannelRow>();
  if (!row) throw new ApiError(404, "Channel not found");
  return row;
}

async function owned(c: AuthedCtx, value: unknown): Promise<ChannelRow> {
  const row = await visible(c, value);
  if (row.owner_id !== c.session.uid) throw new ApiError(403, "Only the owner can do this");
  return row;
}

const channelName = (value: unknown): string => {
  const name = str(value, "name", 40, 1).trim();
  if (BRAND.test(name)) bad("That name is reserved");
  return name;
};

export async function createChannel(c: AuthedCtx) {
  await limit(c.env, c.session.uid, "channel", 5, 24 * 3600_000);
  const kind = str(c.input.kind ?? "channel", "kind", 16);
  if (!KINDS.includes(kind)) bad("Invalid kind");
  const handle = str(c.input.handle, "handle", 32, 3).toLowerCase();
  if (!/^[a-z0-9_]{3,32}$/.test(handle)) bad("Use 3 to 32 letters, digits or _ for the handle");
  if (RESERVED.test(handle)) bad("That handle is reserved");
  const name = channelName(c.input.name);
  const about = str(c.input.about, "about", 300);
  const avatar = c.input.avatar ? avatarValue(c.input.avatar, c.origin) : "001";
  const count = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM channels WHERE owner_id = ? AND deleted_at IS NULL")
    .bind(c.session.uid)
    .first<{ n: number }>();
  if (count!.n >= MAX_OWNED) bad(`You can own up to ${MAX_OWNED} channels`);
  const row = await c.env.DB.prepare(
    `INSERT INTO channels (owner_id, kind, handle, name, about, avatar, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(handle) DO NOTHING RETURNING id`,
  )
    .bind(c.session.uid, kind, handle, name, about, avatar, Date.now())
    .first<{ id: number }>();
  if (!row) throw new ApiError(409, "That handle is taken");
  return { channelId: String(row.id) };
}

export async function updateChannel(c: AuthedCtx) {
  await limit(c.env, c.session.uid, "channel-edit", 20, 3600_000);
  const channel = await owned(c, c.input.channelId);
  const name = c.input.name === undefined ? channel.name : channelName(c.input.name);
  const about = c.input.about === undefined ? channel.about : str(c.input.about, "about", 300);
  const avatar = c.input.avatar ? avatarValue(c.input.avatar, c.origin) : channel.avatar;
  // The operator verified a name and picture. Changing either needs verification again.
  const verified = name === channel.name && avatar === channel.avatar ? channel.verified : 0;
  await c.env.DB.prepare("UPDATE channels SET name = ?, about = ?, avatar = ?, verified = ? WHERE id = ?")
    .bind(name, about, avatar, verified, channel.id)
    .run();
  return true;
}

export async function deleteChannel(c: AuthedCtx) {
  const channel = await owned(c, c.input.channelId);
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE channels SET deleted_at = ? WHERE id = ?").bind(Date.now(), channel.id),
    c.env.DB.prepare("DELETE FROM channel_follows WHERE channel_id = ?").bind(channel.id),
  ]);
  return true;
}

export const channelDetail = async (c: AuthedCtx) => present(c, await visible(c, c.input.channelId));

/** Followed and owned channels, most recently active first. */
export async function following(c: AuthedCtx) {
  const { results } = await c.env.DB.prepare(
    `${SELECT} AND (f.user_id IS NOT NULL OR ch.owner_id = ?1) ORDER BY COALESCE(ch.last_post_at, ch.created_at) DESC LIMIT 200`,
  )
    .bind(c.session.uid)
    .all<ChannelRow>();
  return results.map((r) => present(c, r));
}

/** By exact handle, or the start of a name. */
export async function searchChannels(c: AuthedCtx) {
  await limit(c.env, c.session.uid, "channel-search", 30, 60_000);
  const key = str(c.input.key, "key", 40, 2).trim();
  const prefix = `${key.replace(/[\\%_]/g, "\\$&")}%`;
  const { results } = await c.env.DB.prepare(
    `${SELECT} AND (ch.handle = ?2 OR ch.name LIKE ?3 ESCAPE '\\') ORDER BY ch.verified DESC, followers DESC LIMIT 20`,
  )
    .bind(c.session.uid, key.toLowerCase(), prefix)
    .all<ChannelRow>();
  return results.map((r) => present(c, r));
}

export async function follow(c: AuthedCtx) {
  await limit(c.env, c.session.uid, "follow", 60, 3600_000);
  const channel = await visible(c, c.input.channelId);
  await c.env.DB.prepare(
    `INSERT OR IGNORE INTO channel_follows (channel_id, user_id, last_read_post_id, created_at)
     VALUES (?1, ?2, COALESCE((SELECT MAX(id) FROM channel_posts WHERE channel_id = ?1), 0), ?3)`,
  )
    .bind(channel.id, c.session.uid, Date.now())
    .run();
  return true;
}

export async function unfollow(c: AuthedCtx) {
  await c.env.DB.prepare("DELETE FROM channel_follows WHERE channel_id = ? AND user_id = ?")
    .bind(id(c.input.channelId, "channelId"), c.session.uid)
    .run();
  return true;
}

export async function markChannelRead(c: AuthedCtx) {
  await c.env.DB.prepare(
    `UPDATE channel_follows SET last_read_post_id = COALESCE((SELECT MAX(id) FROM channel_posts WHERE channel_id = ?1), 0)
     WHERE channel_id = ?1 AND user_id = ?2`,
  )
    .bind(id(c.input.channelId, "channelId"), c.session.uid)
    .run();
  return true;
}

export async function channelPosts(c: AuthedCtx) {
  const channel = await visible(c, c.input.channelId);
  const pageSize = Math.min(30, Math.max(1, Math.trunc(Number(c.input.pageSize) || 20)));
  const before = c.input.cursor ? id(c.input.cursor, "cursor") : Number.MAX_SAFE_INTEGER;
  const { results } = await c.env.DB.prepare(
    "SELECT * FROM channel_posts WHERE channel_id = ? AND id < ? AND deleted_at IS NULL ORDER BY id DESC LIMIT ?",
  )
    .bind(channel.id, before, pageSize + 1)
    .all<PostRow>();
  const page = results.slice(0, pageSize);
  return {
    cursor: page.length ? String(page[page.length - 1].id) : "",
    isLast: results.length <= pageSize,
    list: page.map(presentPost),
  };
}

export async function publishPost(c: AuthedCtx) {
  await limit(c.env, c.session.uid, "channel-post", 30, 3600_000);
  const channel = await owned(c, c.input.channelId);
  const p = postMedia(c);
  const now = Date.now();
  const [inserted] = await c.env.DB.batch<{ id: number }>([
    c.env.DB.prepare(
      "INSERT INTO channel_posts (channel_id, content, media_type, media, created_at) VALUES (?, ?, ?, ?, ?) RETURNING id",
    ).bind(channel.id, p.content, p.mediaType, p.media, now),
    c.env.DB.prepare("UPDATE channels SET last_post_at = ? WHERE id = ?").bind(now, channel.id),
  ]);
  return { postId: String(inserted.results[0].id) };
}

export async function deletePost(c: AuthedCtx) {
  const done = await c.env.DB.prepare(
    `UPDATE channel_posts SET deleted_at = ?1 WHERE id = ?2 AND deleted_at IS NULL
       AND channel_id IN (SELECT id FROM channels WHERE owner_id = ?3) RETURNING id`,
  )
    .bind(Date.now(), id(c.input.postId, "postId"), c.session.uid)
    .first();
  if (!done) throw new ApiError(404, "Post not found");
  return true;
}

/** What a reporter saw, or null if they cannot see it. */
export async function channelSnapshot(c: AuthedCtx, type: "channel" | "channelPost", targetId: number): Promise<unknown> {
  const find = (channelId: number) => c.env.DB.prepare(`${SELECT} AND ch.id = ?2`).bind(c.session.uid, channelId).first();
  if (type === "channel") return find(targetId);
  const post = await c.env.DB.prepare("SELECT * FROM channel_posts WHERE id = ? AND deleted_at IS NULL")
    .bind(targetId)
    .first<PostRow>();
  return post && (await find(post.channel_id)) ? post : null;
}

// Operator routes.

export async function adminVerifyChannel(c: Ctx) {
  const done = await c.env.DB.prepare("UPDATE channels SET verified = ? WHERE id = ? AND deleted_at IS NULL RETURNING id")
    .bind(c.input.verified === true ? 1 : 0, id(c.input.channelId, "channelId"))
    .first();
  if (!done) throw new ApiError(404, "Channel not found");
  return true;
}

const keepCopy = (c: Ctx, type: string, targetId: number, row: unknown) =>
  c.env.DB.prepare("INSERT INTO removed_content (target_type, target_id, content, removed_at) VALUES (?, ?, ?, ?)").bind(
    type,
    targetId,
    JSON.stringify(row),
    Date.now(),
  );

/** Hides the channel and its posts. Take individual files down with admin/channel/post/remove or admin/file/remove. */
export async function adminRemoveChannel(c: Ctx) {
  const channelId = id(c.input.channelId, "channelId");
  const row = await c.env.DB.prepare("SELECT * FROM channels WHERE id = ?").bind(channelId).first();
  if (!row) throw new ApiError(404, "Channel not found");
  await c.env.DB.batch([
    keepCopy(c, "channel", channelId, row),
    c.env.DB.prepare("UPDATE channels SET deleted_at = ? WHERE id = ?").bind(Date.now(), channelId),
    c.env.DB.prepare("DELETE FROM channel_follows WHERE channel_id = ?").bind(channelId),
  ]);
  return true;
}

export async function adminRemovePost(c: Ctx) {
  const postId = id(c.input.postId, "postId");
  const row = await c.env.DB.prepare("SELECT * FROM channel_posts WHERE id = ?").bind(postId).first<PostRow>();
  if (!row) throw new ApiError(404, "Post not found");
  await c.env.DB.batch([
    keepCopy(c, "channelPost", postId, row),
    c.env.DB.prepare("UPDATE channel_posts SET deleted_at = ? WHERE id = ?").bind(Date.now(), postId),
  ]);
  for (const url of JSON.parse(row.media) as string[]) await withdrawFile(c.env, c.origin, url);
  return true;
}
