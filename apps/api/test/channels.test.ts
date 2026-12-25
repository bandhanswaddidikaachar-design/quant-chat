import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { call, signup, type TestUser } from "./helpers";

const admin = (path: string, body: unknown) => call("POST", path, { body, headers: { "x-admin-token": "test-admin-token" } });
let n = 0;

async function channel(owner: TestUser, extra: Record<string, unknown> = {}) {
  const handle = `news_${++n}_${Date.now() % 100000}`;
  const reply = await call("POST", "im/channel", { token: owner.token, body: { handle, name: "City news", ...extra } });
  expect(reply.code).toBe(200);
  return { channelId: reply.data.channelId as string, handle };
}

const detail = async (user: TestUser, channelId: string) => call("GET", `im/channel/detail?channelId=${channelId}`, { token: user.token });
const publish = (user: TestUser, channelId: string, content: string) =>
  call("POST", "im/channel/post", { token: user.token, body: { channelId, content } });

describe("channels", () => {
  it("publishes to followers with unread counts", async () => {
    const owner = await signup("owner");
    const reader = await signup("reader");
    const { channelId, handle } = await channel(owner, { kind: "official" });
    await publish(owner, channelId, "before following");

    const found = await call("GET", `im/channel/search?key=${handle}`, { token: reader.token });
    expect(found.data[0]).toMatchObject({ channelId, verified: false, isOwner: false, followerCount: 0 });
    await call("PUT", "im/channel/follow", { token: reader.token, body: { channelId } });
    await publish(owner, channelId, "first");
    await publish(owner, channelId, "second");
    expect((await detail(reader, channelId)).data).toMatchObject({ isFollowing: true, unreadCount: 2, followerCount: 1 });
    await call("PUT", "im/channel/read", { token: reader.token, body: { channelId } });
    expect((await call("GET", "im/channel/following", { token: reader.token })).data[0].unreadCount).toBe(0);

    const page = await call("GET", `im/channel/posts?channelId=${channelId}&pageSize=2`, { token: reader.token });
    expect(page.data.list.map((p: any) => p.content)).toEqual(["second", "first"]);
    const rest = await call("GET", `im/channel/posts?channelId=${channelId}&cursor=${page.data.cursor}`, { token: reader.token });
    expect(rest.data).toMatchObject({ isLast: true, list: [{ content: "before following" }] });
  });

  it("lets only the owner write, and protects names", async () => {
    const owner = await signup("owner");
    const other = await signup("other");
    const { channelId, handle } = await channel(owner);
    expect((await publish(other, channelId, "mine now")).code).toBe(403);
    expect((await call("DELETE", "im/channel", { token: other.token, body: { channelId } })).code).toBe(403);
    const create = (body: Record<string, unknown>) => call("POST", "im/channel", { token: other.token, body });
    expect((await create({ handle, name: "Copy" })).code).toBe(409);
    expect((await create({ handle: "quantchat_help", name: "Help" })).code).toBe(400);
    expect((await create({ handle: "helpful", name: "QuantChat Team" })).code).toBe(400);
  });

  it("is verified only by the operator, and loses it on rename", async () => {
    const owner = await signup("owner");
    const { channelId } = await channel(owner);
    expect((await call("POST", "admin/channel/verify", { body: { channelId, verified: true }, headers: { "x-admin-token": "no" } })).code).toBe(403);
    await call("POST", "im/channel/update", { token: owner.token, body: { channelId, verified: true } });
    expect((await detail(owner, channelId)).data.verified).toBe(false);
    await admin("admin/channel/verify", { channelId, verified: true });
    await call("POST", "im/channel/update", { token: owner.token, body: { channelId, about: "new text" } });
    expect((await detail(owner, channelId)).data.verified).toBe(true);
    await call("POST", "im/channel/update", { token: owner.token, body: { channelId, name: "Your Bank" } });
    expect((await detail(owner, channelId)).data.verified).toBe(false);
  });

  it("honours blocks, reports, takedown and account deletion", async () => {
    const owner = await signup("owner");
    const reader = await signup("reader");
    const { channelId, handle } = await channel(owner);
    const postId = (await publish(owner, channelId, "rude")).data.postId;
    const report = await call("POST", "im/report", { token: reader.token, body: { targetType: "channelPost", targetId: postId, reason: "abuse" } });
    expect(report.code).toBe(200);
    expect((await admin("admin/channel/post/remove", { postId })).code).toBe(200);
    expect((await call("GET", `im/channel/posts?channelId=${channelId}`, { token: reader.token })).data.list).toEqual([]);
    const copy = await env.DB.prepare("SELECT content FROM removed_content WHERE target_type = 'channelPost' AND target_id = ?")
      .bind(Number(postId))
      .first<{ content: string }>();
    expect(copy!.content).toContain("rude");

    await call("PUT", "im/user/black", { token: reader.token, body: { uid: owner.uid } });
    expect((await detail(reader, channelId)).code).toBe(404);
    expect((await call("GET", `im/channel/search?key=${handle}`, { token: reader.token })).data).toEqual([]);
    await call("DELETE", "im/user/black", { token: reader.token, body: { uid: owner.uid } });
    expect((await detail(reader, channelId)).code).toBe(200);

    await call("POST", "im/user/deleteAccount", { token: owner.token, body: { password: "correct horse battery" } });
    expect((await detail(reader, channelId)).code).toBe(404);
    const taken = await call("POST", "im/channel", { token: reader.token, body: { handle, name: "Reuse" } });
    expect(taken.code).toBe(409);
  });
});
