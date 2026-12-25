/** Block, report, operator takedown and account deletion. */
import { limit, type AuthedCtx, type Ctx } from "./context";
import { guardStub, roomStub, userStub, type Env } from "./env";
import { channelSnapshot } from "./channels";
import { feedSnapshot } from "./feeds";
import { cleanUpStories, storySnapshot } from "./stories";
import { broadcast, memberChange, memberIds, memberList } from "./groups";
import { ApiError, bad, id, str } from "./http";
import { MESSAGE_SELECT, type MessageRow } from "./messages";

export async function blockedBetween(db: D1Database, a: number, b: number): Promise<boolean> {
  const row = await db
    .prepare("SELECT 1 FROM blocks WHERE (user_id = ?1 AND blocked_id = ?2) OR (user_id = ?2 AND blocked_id = ?1)")
    .bind(a, b)
    .first();
  return row !== null;
}

/** Also keeps the direct chat's "shield" switch in step, which is HuLa's block button. */
export async function setBlock(env: Env, me: number, target: number, on: boolean): Promise<void> {
  const shield = env.DB.prepare(
    "UPDATE members SET shield = ? WHERE user_id = ? AND room_id = (SELECT id FROM rooms WHERE direct_key = ?)",
  ).bind(on ? 1 : 0, me, `${Math.min(me, target)}:${Math.max(me, target)}`);
  if (!on) {
    await env.DB.batch([env.DB.prepare("DELETE FROM blocks WHERE user_id = ? AND blocked_id = ?").bind(me, target), shield]);
    return;
  }
  await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO blocks (user_id, blocked_id, created_at) VALUES (?, ?, ?)").bind(me, target, Date.now()),
    env.DB.prepare(
      "UPDATE applies SET status = 3 WHERE status = 0 AND ((from_id = ?1 AND to_id = ?2) OR (from_id = ?2 AND to_id = ?1))",
    ).bind(me, target),
    shield,
  ]);
}

const target = (c: AuthedCtx) => {
  const uid = id(c.input.uid, "uid");
  if (uid === c.session.uid) bad("You cannot block yourself");
  return uid;
};

export async function block(c: AuthedCtx) {
  await limit(c.env, c.session.uid, "block", 60, 3600_000);
  await setBlock(c.env, c.session.uid, target(c), true);
  return true;
}

export async function unblock(c: AuthedCtx) {
  await setBlock(c.env, c.session.uid, target(c), false);
  return true;
}

export async function blockList(c: AuthedCtx) {
  const { results } = await c.env.DB.prepare(
    "SELECT u.id, u.name, u.avatar, u.account FROM blocks b JOIN users u ON u.id = b.blocked_id WHERE b.user_id = ? ORDER BY u.name",
  )
    .bind(c.session.uid)
    .all<{ id: number; name: string; avatar: string; account: string }>();
  return results.map((u) => ({ uid: String(u.id), name: u.name, avatar: u.avatar, account: u.account }));
}

/** The reported content, only if the reporter can see it. */
async function snapshot(c: AuthedCtx, type: string, targetId: number): Promise<unknown> {
  const db = c.env.DB;
  const me = c.session.uid;
  if (type === "message") {
    return db
      .prepare(`${MESSAGE_SELECT} JOIN members me ON me.room_id = m.room_id AND me.user_id = ? AND m.id > me.join_msg_id WHERE m.id = ?`)
      .bind(me, targetId)
      .first();
  }
  if (type === "user") return db.prepare("SELECT id, name, avatar, resume FROM users WHERE id = ?").bind(targetId).first();
  if (type === "group") {
    return db
      .prepare("SELECT r.id, r.name, r.avatar FROM rooms r JOIN members m ON m.room_id = r.id WHERE r.id = ? AND r.type = 1 AND m.user_id = ?")
      .bind(targetId, me)
      .first();
  }
  if (type === "feed" || type === "comment") return feedSnapshot(c, type, targetId);
  if (type === "channel" || type === "channelPost") return channelSnapshot(c, type, targetId);
  if (type === "story") return storySnapshot(c, targetId);
  return bad("Invalid targetType");
}

export async function report(c: AuthedCtx) {
  await limit(c.env, c.session.uid, "report", 20, 3600_000);
  const type = str(c.input.targetType, "targetType", 16, 1);
  const targetId = id(c.input.targetId, "targetId");
  const reason = str(c.input.reason, "reason", 500, 1);
  const seen = await snapshot(c, type, targetId);
  if (!seen) throw new ApiError(404, "Not found");
  await c.env.DB.prepare(
    "INSERT INTO reports (reporter_id, target_type, target_id, reason, snapshot, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  )
    .bind(c.session.uid, type, targetId, reason, JSON.stringify(seen), Date.now())
    .run();
  return true;
}

// Operator routes.

export async function adminReports(c: Ctx) {
  const status = Number(c.input.status ?? 0);
  const { results } = await c.env.DB.prepare("SELECT * FROM reports WHERE status = ? AND id > ? ORDER BY id LIMIT 100")
    .bind(status, Math.max(0, Math.trunc(Number(c.input.after) || 0)))
    .all<Record<string, unknown>>();
  return results.map((r) => ({ ...r, snapshot: JSON.parse(r.snapshot as string) }));
}

export async function adminResolveReport(c: Ctx) {
  const status = Number(c.input.status);
  if (status !== 1 && status !== 2) bad("Invalid status");
  await c.env.DB.prepare("UPDATE reports SET status = ?, resolved_at = ? WHERE id = ?")
    .bind(status, Date.now(), id(c.input.id, "id"))
    .run();
  return true;
}

/** Keeps a copy for the record, but takes the public URL down. */
export async function withdrawFile(env: Env, origin: string, url: unknown): Promise<void> {
  if (typeof url !== "string" || !url.startsWith(`${origin}/files/`)) return;
  await withdrawKey(env, url.slice(`${origin}/files/`.length));
}

export async function withdrawKey(env: Env, key: string): Promise<void> {
  if (key.startsWith("_removed/")) return;
  const object = await env.MEDIA.get(key);
  if (!object) return;
  await env.MEDIA.put(`_removed/${key}`, object.body, { httpMetadata: object.httpMetadata });
  await env.MEDIA.delete(key);
}

export async function adminRemoveMessage(c: Ctx) {
  const msgId = id(c.input.msgId, "msgId");
  const row = await c.env.DB.prepare(`${MESSAGE_SELECT} WHERE m.id = ?`).bind(msgId).first<MessageRow>();
  if (!row) throw new ApiError(404, "Message not found");
  if (row.recalled_by !== 0) {
    await c.env.DB.prepare("INSERT INTO removed_content (target_type, target_id, content, removed_at) VALUES ('message', ?, ?, ?)")
      .bind(msgId, JSON.stringify(row), Date.now())
      .run();
    const body = JSON.parse(row.body) as { url?: string; thumbUrl?: string };
    await withdrawFile(c.env, c.origin, body.url);
    await withdrawFile(c.env, c.origin, body.thumbUrl);
    await roomStub(c.env, row.room_id).remove(row.room_id, msgId);
  }
  return true;
}

/** For files whose message is already gone, for example one recalled after it was reported. */
export async function adminRemoveFile(c: Ctx) {
  const url = str(c.input.url, "url", 512, 1);
  await c.env.DB.prepare("INSERT INTO removed_content (target_type, target_id, content, removed_at) VALUES ('file', 0, ?, ?)")
    .bind(url, Date.now())
    .run();
  await withdrawFile(c.env, c.origin, url);
  return true;
}

export async function adminRemoveFeed(c: Ctx) {
  const feedId = id(c.input.feedId, "feedId");
  const row = await c.env.DB.prepare("SELECT * FROM feeds WHERE id = ?").bind(feedId).first<{ media: string }>();
  if (!row) throw new ApiError(404, "Post not found");
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO removed_content (target_type, target_id, content, removed_at) VALUES ('feed', ?, ?, ?)").bind(
      feedId,
      JSON.stringify(row),
      Date.now(),
    ),
    c.env.DB.prepare("UPDATE feeds SET deleted_at = ? WHERE id = ?").bind(Date.now(), feedId),
  ]);
  for (const url of JSON.parse(row.media) as string[]) await withdrawFile(c.env, c.origin, url);
  return true;
}

export async function adminRemoveComment(c: Ctx) {
  const commentId = id(c.input.commentId, "commentId");
  const row = await c.env.DB.prepare("SELECT * FROM feed_comments WHERE id = ?").bind(commentId).first();
  if (!row) throw new ApiError(404, "Comment not found");
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO removed_content (target_type, target_id, content, removed_at) VALUES ('comment', ?, ?, ?)").bind(
      commentId,
      JSON.stringify(row),
      Date.now(),
    ),
    c.env.DB.prepare("UPDATE feed_comments SET deleted_at = ? WHERE id = ?").bind(Date.now(), commentId),
  ]);
  return true;
}

export async function adminRemoveGroup(c: Ctx) {
  const roomId = id(c.input.roomId, "roomId");
  const uids = await memberIds(c.env, roomId);
  const done = await c.env.DB.prepare(
    "UPDATE rooms SET dissolved_at = ? WHERE id = ? AND type = 1 AND dissolved_at IS NULL RETURNING id",
  )
    .bind(Date.now(), roomId)
    .first();
  if (!done) throw new ApiError(404, "Group not found");
  await broadcast(c.env, uids, "roomDissolution", String(roomId));
  return true;
}

/**
 * Erases the profile, sign-in data and contacts. Messages already delivered stay with their recipients
 * under "Deleted user". Reports and removed content are kept.
 */
export async function eraseAccount(env: Env, uid: number): Promise<void> {
  const user = await env.DB.prepare("SELECT email FROM users WHERE id = ? AND status <> 2").bind(uid).first<{ email: string }>();
  if (!user) throw new ApiError(404, "User not found");

  const { results: groups } = await env.DB.prepare(
    "SELECT r.id, m.role FROM members m JOIN rooms r ON r.id = m.room_id WHERE m.user_id = ? AND r.type = 1 AND r.dissolved_at IS NULL",
  )
    .bind(uid)
    .all<{ id: number; role: number }>();
  for (const group of groups) {
    const leaving = await memberList(env, group.id, [uid]);
    await env.DB.prepare("DELETE FROM members WHERE room_id = ? AND user_id = ?").bind(group.id, uid).run();
    if (group.role === 1) {
      const next = await env.DB.prepare("SELECT user_id FROM members WHERE room_id = ? ORDER BY role, joined_at, user_id LIMIT 1")
        .bind(group.id)
        .first<{ user_id: number }>();
      if (next) {
        await env.DB.prepare("UPDATE members SET role = 1 WHERE room_id = ? AND user_id = ?").bind(group.id, next.user_id).run();
      } else {
        await env.DB.prepare("UPDATE rooms SET dissolved_at = ? WHERE id = ?").bind(Date.now(), group.id).run();
      }
    }
    await memberChange(env, group.id, 3, leaving);
  }

  const { results: friends } = await env.DB.prepare("SELECT friend_id FROM friends WHERE user_id = ?")
    .bind(uid)
    .all<{ friend_id: number }>();
  const run = (sql: string, ...values: unknown[]) => env.DB.prepare(sql).bind(...values);
  await env.DB.batch([
    run(
      "UPDATE users SET account = ?1, email = ?1, pass_hash = '', name = 'Deleted user', avatar = '001', sex = 1, resume = '', status = 2, online = 0 WHERE id = ?2",
      `deleted:${uid}`,
      uid,
    ),
    run("DELETE FROM sessions WHERE user_id = ?", uid),
    run("DELETE FROM agent_grants WHERE user_id = ?", uid),
    run("DELETE FROM agent_actions WHERE user_id = ?", uid),
    run("DELETE FROM invites WHERE email = ?", user.email),
    run("DELETE FROM friends WHERE user_id = ?1 OR friend_id = ?1", uid),
    run("DELETE FROM applies WHERE from_id = ?1 OR to_id = ?1", uid),
    run("DELETE FROM blocks WHERE user_id = ?1 OR blocked_id = ?1", uid),
    run("DELETE FROM emojis WHERE user_id = ?", uid),
    run("DELETE FROM qr_codes WHERE created_by = ?", uid),
    run("DELETE FROM marks WHERE user_id = ?", uid),
    run("UPDATE feeds SET content = '', media = '[]', deleted_at = ?1 WHERE user_id = ?2", Date.now(), uid),
    run("DELETE FROM feed_audience WHERE user_id = ?1 OR feed_id IN (SELECT id FROM feeds WHERE user_id = ?1)", uid),
    run("DELETE FROM feed_likes WHERE user_id = ?", uid),
    run("DELETE FROM feed_comments WHERE user_id = ?", uid),
    run("UPDATE channel_posts SET content = '', media = '[]', deleted_at = ?1 WHERE channel_id IN (SELECT id FROM channels WHERE owner_id = ?2)", Date.now(), uid),
    run("DELETE FROM channel_follows WHERE user_id = ?1 OR channel_id IN (SELECT id FROM channels WHERE owner_id = ?1)", uid),
    run("UPDATE channels SET name = 'Deleted channel', about = '', avatar = '001', verified = 0, deleted_at = ?1 WHERE owner_id = ?2", Date.now(), uid),
    run("UPDATE members SET my_name = '', remark = '' WHERE user_id = ?", uid),
  ]);
  const avatars = await env.MEDIA.list({ prefix: `avatar/${uid}/` });
  // Group pictures upload to the same prefix, so keep anything a group or another user still shows.
  const prefix = `%/files/avatar/${uid}/%`;
  const { results: inUse } = await env.DB.prepare(
    "SELECT avatar FROM rooms WHERE avatar LIKE ?1 UNION SELECT avatar FROM users WHERE avatar LIKE ?1 AND id <> ?2",
  )
    .bind(prefix, uid)
    .all<{ avatar: string }>();
  const unused = avatars.objects.map((o) => o.key).filter((key) => !inUse.some((r) => r.avatar.endsWith(`/files/${key}`)));
  if (unused.length) await env.MEDIA.delete(unused);
  await cleanUpStories(env, uid, true);
  await env.DB.prepare("DELETE FROM story_views WHERE user_id = ?").bind(uid).run();
  await userStub(env, uid).wipe();
  await broadcast(env, friends.map((f) => f.friend_id), "deleteFriend", { uid: String(uid) });
}

export async function deleteAccount(c: AuthedCtx) {
  await limit(c.env, c.session.uid, "delete-account", 5, 900_000);
  const user = (await c.env.DB.prepare("SELECT email, pass_hash FROM users WHERE id = ?")
    .bind(c.session.uid)
    .first<{ email: string; pass_hash: string }>())!;
  const password = str(c.input.password, "password", 128, 1);
  if (!(await guardStub(c.env, `login:${user.email}`).verify(password, user.pass_hash))) bad("Wrong password");
  await eraseAccount(c.env, c.session.uid);
  return true;
}

export async function adminDeleteUser(c: Ctx) {
  await eraseAccount(c.env, id(c.input.uid, "uid"));
  return true;
}
