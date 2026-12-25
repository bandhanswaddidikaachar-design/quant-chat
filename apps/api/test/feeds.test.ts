import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { befriend, call, connect, signup, type TestUser } from "./helpers";

/** author is friends with a and b; a and b are strangers to each other. */
async function circle() {
  const author = await signup("author");
  const a = await signup("fa");
  const b = await signup("fb");
  await befriend(author, a);
  await befriend(author, b);
  return { author, a, b };
}

const publish = (user: TestUser, extra: Record<string, unknown> = {}) =>
  call("POST", "im/feed/pushFeed", { token: user.token, body: { content: "hello", mediaType: 0, permission: "open", ...extra } });

const list = async (user: TestUser) => (await call("POST", "im/feed/list", { token: user.token, body: { pageSize: 20 } })).data.list as any[];

describe("moments", () => {
  it("shows posts to the allowed friends only", async () => {
    const { author, a, b } = await circle();
    const stranger = await signup("stranger");
    const socket = await connect(a);
    await publish(author);
    expect(await socket.next("feedSendMsg")).toEqual({ uid: author.uid });
    await socket.close();
    await publish(author, { content: "only a", permission: "partVisible", uidList: [a.uid] });
    await publish(author, { content: "not a", permission: "notAnyone", uidList: [a.uid] });
    await publish(author, { content: "mine", permission: "privacy" });

    expect((await list(a)).map((f) => f.content)).toEqual(["only a", "hello"]);
    expect((await list(b)).map((f) => f.content)).toEqual(["not a", "hello"]);
    expect(await list(author)).toHaveLength(4);
    expect(await list(stranger)).toEqual([]);
    const hidden = (await list(author)).find((f) => f.content === "mine").id;
    expect((await call("GET", `im/feed/detail?feedId=${hidden}`, { token: a.token })).code).toBe(404);
  });

  it("shows likes and comments only between friends, and notifies the author", async () => {
    const { author, a, b } = await circle();
    await publish(author);
    const feedId = (await list(a))[0].id;
    const socket = await connect(author);
    await call("POST", "im/feed/like/toggle", { token: a.token, body: { feedId, actType: 1 } });
    expect(await socket.next("feedNotify")).toMatchObject({ feedId, operatorUid: a.uid, isUnlike: false });
    await call("POST", "im/feed/comment/add", { token: a.token, body: { feedId, content: "nice" } });
    expect(await socket.next("feedNotify")).toMatchObject({ comment: { content: "nice" } });
    await socket.close();

    expect((await list(author))[0]).toMatchObject({ likeCount: 1, commentCount: 1 });
    expect((await list(b))[0]).toMatchObject({ likeCount: 0, commentCount: 0, likeList: [], commentList: [] });

    const commentId = (await list(author))[0].commentList[0].id;
    // b cannot see a's comment, so cannot reply to it or delete it.
    const reply = await call("POST", "im/feed/comment/add", { token: b.token, body: { feedId, content: "?", replyCommentId: commentId } });
    expect(reply.code).toBe(400);
    expect((await call("POST", "im/feed/comment/delete", { token: b.token, body: { commentId } })).code).toBe(404);
    expect((await call("POST", "im/feed/comment/delete", { token: author.token, body: { commentId } })).code).toBe(200);
    expect((await call("GET", `im/feed/comment/count?feedId=${feedId}`, { token: author.token })).data).toBe(0);
  });

  it("hides posts after a block, and lets only the author change them", async () => {
    const { author, a } = await circle();
    await publish(author);
    const feedId = (await list(a))[0].id;
    const edit = (token: string) =>
      call("POST", "im/feed/edit", { token, body: { id: feedId, content: "edited", mediaType: 0, permission: "open" } });
    expect((await edit(a.token)).code).toBe(404);
    expect((await edit(author.token)).code).toBe(200);
    expect((await call("POST", "im/feed/del", { token: a.token, body: { feedId } })).code).toBe(404);
    await call("PUT", "im/user/black", { token: author.token, body: { uid: a.uid } });
    expect(await list(a)).toEqual([]);
    expect((await call("POST", "im/feed/like/toggle", { token: a.token, body: { feedId, actType: 1 } })).code).toBe(404);
  });

  it("keeps a copy of a removed comment even after its author deletes the account", async () => {
    const { author, a } = await circle();
    await publish(author);
    const feedId = (await list(a))[0].id;
    await call("POST", "im/feed/comment/add", { token: a.token, body: { feedId, content: "abusive words" } });
    const commentId = (await list(author))[0].commentList[0].id;
    const removed = await call("POST", "admin/comment/remove", { body: { commentId }, headers: { "x-admin-token": "test-admin-token" } });
    expect(removed.code).toBe(200);
    await call("POST", "im/user/deleteAccount", { token: a.token, body: { password: "correct horse battery" } });
    const copy = await env.DB.prepare("SELECT content FROM removed_content WHERE target_type = 'comment' AND target_id = ?")
      .bind(Number(commentId))
      .first<{ content: string }>();
    expect(copy!.content).toContain("abusive words");
  });

  it("validates media and supports report and takedown", async () => {
    const { author, a } = await circle();
    expect((await publish(author, { mediaType: 1, urls: ["https://evil.example/a.png"] })).code).toBe(400);
    expect((await publish(author, { mediaType: 1, urls: [] })).code).toBe(400);
    await publish(author);
    const feedId = (await list(a))[0].id;
    const report = await call("POST", "im/report", { token: a.token, body: { targetType: "feed", targetId: feedId, reason: "spam" } });
    expect(report.code).toBe(200);
    const removed = await call("POST", "admin/feed/remove", { body: { feedId }, headers: { "x-admin-token": "test-admin-token" } });
    expect(removed.code).toBe(200);
    expect(await list(a)).toEqual([]);
  });
});
