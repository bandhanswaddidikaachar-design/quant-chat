/**
 * Moments. A post is visible to its author and to the author's friends allowed by its permission.
 * Likes and comments are visible only from yourself, the author and your own friends.
 */
import { limit, type AuthedCtx } from "./context";
import { userStub, type Env } from "./env";
import { ApiError, bad, id, idList, str } from "./http";

const PERMISSIONS = ["privacy", "open", "partVisible", "notAnyone"];
const MAX_COMMENTS = 500;

export const blocked = (a: string, b: string) =>
  `EXISTS (SELECT 1 FROM blocks WHERE (user_id = ${a} AND blocked_id = ${b}) OR (user_id = ${b} AND blocked_id = ${a}))`;

/** SQL condition: viewer ?1 may see post `f`. */
const VISIBLE = `f.deleted_at IS NULL AND (f.user_id = ?1 OR (
  EXISTS (SELECT 1 FROM friends WHERE user_id = ?1 AND friend_id = f.user_id)
  AND NOT ${blocked("?1", "f.user_id")}
  AND EXISTS (SELECT 1 FROM users WHERE id = f.user_id AND status = 0)
  AND (f.permission = 'open'
    OR (f.permission = 'partVisible' AND EXISTS (SELECT 1 FROM feed_audience WHERE feed_id = f.id AND user_id = ?1))
    OR (f.permission = 'notAnyone' AND NOT EXISTS (SELECT 1 FROM feed_audience WHERE feed_id = f.id AND user_id = ?1)))))`;

/** SQL condition: viewer ?1 may see the like or comment `x` on post `f`. */
const ACTOR_VISIBLE = `(x.user_id IN (?1, f.user_id)
  OR (EXISTS (SELECT 1 FROM friends WHERE user_id = ?1 AND friend_id = x.user_id) AND NOT ${blocked("?1", "x.user_id")}))`;

interface FeedRow {
  id: number;
  user_id: number;
  content: string;
  media_type: number;
  media: string;
  permission: string;
  created_at: number;
  name: string;
  avatar: string;
}

const FEED_SELECT = `SELECT f.*, u.name, u.avatar FROM feeds f JOIN users u ON u.id = f.user_id WHERE ${VISIBLE}`;

async function likes(c: AuthedCtx, feedIds: number[]) {
  const { results } = await c.env.DB.prepare(
    `SELECT x.feed_id, x.user_id, u.name, u.avatar FROM feed_likes x
     JOIN feeds f ON f.id = x.feed_id JOIN users u ON u.id = x.user_id
     WHERE x.feed_id IN (SELECT value FROM json_each(?2)) AND ${ACTOR_VISIBLE} ORDER BY x.created_at`,
  )
    .bind(c.session.uid, JSON.stringify(feedIds))
    .all<{ feed_id: number; user_id: number; name: string; avatar: string }>();
  return results.map((r) => ({ feedId: r.feed_id, uid: String(r.user_id), userName: r.name, userAvatar: r.avatar }));
}

async function comments(c: AuthedCtx, feedIds: number[]) {
  const { results } = await c.env.DB.prepare(
    `SELECT x.id, x.feed_id, x.user_id, x.reply_comment_id, x.reply_uid, x.content, x.created_at,
       u.name, u.avatar, r.name AS reply_name
     FROM feed_comments x JOIN feeds f ON f.id = x.feed_id JOIN users u ON u.id = x.user_id
     LEFT JOIN users r ON r.id = x.reply_uid
     WHERE x.feed_id IN (SELECT value FROM json_each(?2)) AND x.deleted_at IS NULL AND ${ACTOR_VISIBLE} ORDER BY x.id`,
  )
    .bind(c.session.uid, JSON.stringify(feedIds))
    .all<{
      id: number;
      feed_id: number;
      user_id: number;
      reply_comment_id: number | null;
      reply_uid: number | null;
      content: string;
      created_at: number;
      name: string;
      avatar: string;
      reply_name: string | null;
    }>();
  return results.map((r) => ({
    id: String(r.id),
    feedId: String(r.feed_id),
    uid: String(r.user_id),
    userName: r.name,
    userAvatar: r.avatar,
    replyCommentId: r.reply_comment_id === null ? null : String(r.reply_comment_id),
    replyUid: r.reply_uid === null ? null : String(r.reply_uid),
    replyUserName: r.reply_name,
    content: r.content,
    createTime: r.created_at,
  }));
}

async function present(c: AuthedCtx, rows: FeedRow[]) {
  const ids = rows.map((r) => r.id);
  const [allLikes, allComments] = await Promise.all([likes(c, ids), comments(c, ids)]);
  return rows.map((f) => {
    const likeList = allLikes.filter((l) => l.feedId === f.id).map(({ feedId: _, ...l }) => l);
    const commentList = allComments.filter((m) => m.feedId === String(f.id));
    return {
      id: String(f.id),
      uid: String(f.user_id),
      userName: f.name,
      userAvatar: f.avatar,
      content: f.content,
      mediaType: f.media_type,
      urls: JSON.parse(f.media) as string[],
      permission: f.permission,
      createTime: f.created_at,
      likeCount: likeList.length,
      commentCount: commentList.length,
      hasLiked: likeList.some((l) => l.uid === String(c.session.uid)),
      likeList,
      commentList,
    };
  });
}

/** The post, or 404 when it does not exist or the caller may not see it. */
async function visible(c: AuthedCtx, value: unknown): Promise<FeedRow> {
  const row = await c.env.DB.prepare(`${FEED_SELECT} AND f.id = ?2`).bind(c.session.uid, id(value, "feedId")).first<FeedRow>();
  if (!row) throw new ApiError(404, "Post not found");
  return row;
}

export async function feedList(c: AuthedCtx) {
  const pageSize = Math.min(30, Math.max(1, Math.trunc(Number(c.input.pageSize) || 20)));
  const before = c.input.cursor ? id(c.input.cursor, "cursor") : Number.MAX_SAFE_INTEGER;
  const userName = c.input.userName ? str(c.input.userName, "userName", 32) : null;
  const { results } = await c.env.DB.prepare(
    `${FEED_SELECT} AND f.id < ?2 AND (?3 IS NULL OR u.name = ?3) ORDER BY f.id DESC LIMIT ?4`,
  )
    .bind(c.session.uid, before, userName, pageSize + 1)
    .all<FeedRow>();
  const page = results.slice(0, pageSize);
  return {
    cursor: page.length ? String(page[page.length - 1].id) : "",
    isLast: results.length <= pageSize,
    list: await present(c, page),
    total: page.length,
  };
}

export async function feedDetail(c: AuthedCtx) {
  return (await present(c, [await visible(c, c.input.feedId)]))[0];
}

/** Text and attachments of a post, shared with channels. `media` is a JSON array of this server's file URLs. */
export function postMedia(c: AuthedCtx) {
  const content = str(c.input.content, "content", 2000);
  const mediaType = Number(c.input.mediaType ?? 0);

  // HuLa's TypeScript sends `urls`, the upstream Java field is `images`, and videos use `videoUrl`.
  const source = mediaType === 2 && c.input.videoUrl ? [c.input.videoUrl] : (c.input.urls ?? c.input.images ?? []);
  if (!Array.isArray(source)) bad("Invalid urls");
  const media = (source as unknown[]).map((u) => str(u, "url", 512, 1));
  if (!media.every((u) => u.startsWith(`${c.origin}/files/`))) bad("Invalid url");
  const count = { 0: [0, 0], 1: [1, 9], 2: [1, 1] }[mediaType];
  if (!count || media.length < count[0] || media.length > count[1]) bad("Invalid media");
  if (mediaType === 0 && !content.trim()) bad("Write something first");
  return { content, mediaType, media: JSON.stringify(media) };
}

/** Validates the parts of a Moment that publish and edit share. */
function post(c: AuthedCtx) {
  const permission = str(c.input.permission ?? "open", "permission", 16);
  if (!PERMISSIONS.includes(permission)) bad("Invalid permission");
  if (Array.isArray(c.input.targetIds) && c.input.targetIds.length) bad("Tags are not supported yet");
  const listed = permission === "partVisible" || permission === "notAnyone";
  const audience = listed ? idList(c.input.uidList ?? [], "uidList", 500) : [];
  if (permission === "partVisible" && !audience.length) bad("Choose who can see this");
  return { ...postMedia(c), permission, audience };
}

const addAudience = (env: Env, feedId: number, uids: number[]) =>
  env.DB.prepare("INSERT INTO feed_audience (feed_id, user_id) SELECT ?, value FROM json_each(?)").bind(feedId, JSON.stringify(uids));

/** Tells the friends who may see a new post. */
async function announce(c: AuthedCtx, feedId: number): Promise<void> {
  const { results } = await c.env.DB.prepare(
    `SELECT fr.friend_id AS uid FROM friends fr, feeds f WHERE fr.user_id = ?1 AND f.id = ?2
       AND (f.permission = 'open'
         OR (f.permission = 'partVisible' AND fr.friend_id IN (SELECT user_id FROM feed_audience WHERE feed_id = f.id))
         OR (f.permission = 'notAnyone' AND fr.friend_id NOT IN (SELECT user_id FROM feed_audience WHERE feed_id = f.id)))
       AND NOT ${blocked("?1", "fr.friend_id")} LIMIT 500`,
  )
    .bind(c.session.uid, feedId)
    .all<{ uid: number }>();
  for (let i = 0; i < results.length; i += 50) {
    await Promise.allSettled(
      results.slice(i, i + 50).map((r) => userStub(c.env, r.uid).notify("feedSendMsg", { uid: String(c.session.uid) })),
    );
  }
}

export async function publish(c: AuthedCtx) {
  await limit(c.env, c.session.uid, "feed", 10, 3600_000);
  const p = post(c);
  const row = await c.env.DB.prepare(
    "INSERT INTO feeds (user_id, content, media_type, media, permission, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id",
  )
    .bind(c.session.uid, p.content, p.mediaType, p.media, p.permission, Date.now())
    .first<{ id: number }>();
  if (p.audience.length) await addAudience(c.env, row!.id, p.audience).run();
  await announce(c, row!.id);
  return true;
}

async function own(c: AuthedCtx, value: unknown): Promise<number> {
  const feedId = id(value, "feedId");
  const row = await c.env.DB.prepare("SELECT 1 FROM feeds WHERE id = ? AND user_id = ? AND deleted_at IS NULL")
    .bind(feedId, c.session.uid)
    .first();
  if (!row) throw new ApiError(404, "Post not found");
  return feedId;
}

export async function editFeed(c: AuthedCtx) {
  const feedId = await own(c, c.input.id);
  const p = post(c);
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE feeds SET content = ?, media_type = ?, media = ?, permission = ? WHERE id = ?").bind(
      p.content,
      p.mediaType,
      p.media,
      p.permission,
      feedId,
    ),
    c.env.DB.prepare("DELETE FROM feed_audience WHERE feed_id = ?").bind(feedId),
    addAudience(c.env, feedId, p.audience),
  ]);
  return true;
}

export async function deleteFeed(c: AuthedCtx) {
  const feedId = await own(c, c.input.feedId);
  await c.env.DB.prepare("UPDATE feeds SET deleted_at = ? WHERE id = ?").bind(Date.now(), feedId).run();
  return true;
}

export async function feedPermission(c: AuthedCtx) {
  const feedId = await own(c, c.input.feedId);
  const { results } = await c.env.DB.prepare("SELECT user_id FROM feed_audience WHERE feed_id = ?")
    .bind(feedId)
    .all<{ user_id: number }>();
  return { uidList: results.map((r) => String(r.user_id)), targetIds: [] };
}

async function notifyAuthor(c: AuthedCtx, feed: FeedRow, extra: Record<string, unknown>): Promise<void> {
  if (feed.user_id === c.session.uid) return;
  const me = (await c.env.DB.prepare("SELECT name, avatar FROM users WHERE id = ?")
    .bind(c.session.uid)
    .first<{ name: string; avatar: string }>())!;
  await userStub(c.env, feed.user_id).notify("feedNotify", {
    uid: String(c.session.uid),
    feedId: String(feed.id),
    feedOwnerUid: String(feed.user_id),
    operatorUid: String(c.session.uid),
    operatorName: me.name,
    operatorAvatar: me.avatar,
    ...extra,
  });
}

export async function toggleLike(c: AuthedCtx) {
  await limit(c.env, c.session.uid, "like", 60, 60_000);
  const feed = await visible(c, c.input.feedId);
  const actType = Number(c.input.actType);
  if (actType !== 1 && actType !== 2) bad("Invalid actType");
  const statement =
    actType === 1
      ? c.env.DB.prepare("INSERT OR IGNORE INTO feed_likes (feed_id, user_id, created_at) VALUES (?, ?, ?)").bind(
          feed.id,
          c.session.uid,
          Date.now(),
        )
      : c.env.DB.prepare("DELETE FROM feed_likes WHERE feed_id = ? AND user_id = ?").bind(feed.id, c.session.uid);
  if ((await statement.run()).meta.changes) await notifyAuthor(c, feed, { isUnlike: actType === 2 });
  return true;
}

const likesFor = async (c: AuthedCtx) => (await likes(c, [(await visible(c, c.input.feedId)).id])).map(({ feedId: _, ...l }) => l);
export const likeList = likesFor;
export const likeCount = async (c: AuthedCtx) => (await likesFor(c)).length;
export const hasLiked = async (c: AuthedCtx) => (await likesFor(c)).some((l) => l.uid === String(c.session.uid));

export const commentAll = async (c: AuthedCtx) => comments(c, [(await visible(c, c.input.feedId)).id]);
export const commentCount = async (c: AuthedCtx) => (await commentAll(c)).length;

export async function addComment(c: AuthedCtx) {
  await limit(c.env, c.session.uid, "comment", 20, 60_000);
  const feed = await visible(c, c.input.feedId);
  const content = str(c.input.content, "content", 500, 1);
  const total = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM feed_comments WHERE feed_id = ?").bind(feed.id).first<{ n: number }>();
  if (total!.n >= MAX_COMMENTS) bad("This post cannot take more comments");

  let replyId: number | null = null;
  let replyUid: number | null = null;
  if (c.input.replyCommentId) {
    const target = (await comments(c, [feed.id])).find((m) => m.id === String(id(c.input.replyCommentId, "replyCommentId")));
    if (!target) bad("Invalid replyCommentId");
    replyId = Number(target!.id);
    replyUid = Number(target!.uid);
  }
  await c.env.DB.prepare(
    "INSERT INTO feed_comments (feed_id, user_id, reply_comment_id, reply_uid, content, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  )
    .bind(feed.id, c.session.uid, replyId, replyUid, content, Date.now())
    .run();
  await notifyAuthor(c, feed, { comment: { content } });
  return true;
}

/** By the comment's author or the post's author. */
export async function deleteComment(c: AuthedCtx) {
  const done = await c.env.DB.prepare(
    `UPDATE feed_comments SET deleted_at = ?1 WHERE id = ?2 AND deleted_at IS NULL
       AND (user_id = ?3 OR feed_id IN (SELECT id FROM feeds WHERE user_id = ?3)) RETURNING id`,
  )
    .bind(Date.now(), id(c.input.commentId, "commentId"), c.session.uid)
    .first();
  if (!done) throw new ApiError(404, "Comment not found");
  return true;
}

/** What a reporter saw, or null if they cannot see it. */
export async function feedSnapshot(c: AuthedCtx, type: "feed" | "comment", targetId: number): Promise<unknown> {
  if (type === "feed") return c.env.DB.prepare(`${FEED_SELECT} AND f.id = ?2`).bind(c.session.uid, targetId).first();
  const row = await c.env.DB.prepare("SELECT feed_id FROM feed_comments WHERE id = ?").bind(targetId).first<{ feed_id: number }>();
  if (!row || !(await c.env.DB.prepare(`${FEED_SELECT} AND f.id = ?2`).bind(c.session.uid, row.feed_id).first())) return null;
  return (await comments(c, [row.feed_id])).find((m) => m.id === String(targetId)) ?? null;
}
