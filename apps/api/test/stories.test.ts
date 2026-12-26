import { env, runDurableObjectAlarm, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { befriend, call, ORIGIN, signup, type TestUser } from "./helpers";

async function friends() {
  const author = await signup("author");
  const a = await signup("sa");
  const b = await signup("sb");
  await befriend(author, a);
  await befriend(author, b);
  return { author, a, b };
}

async function upload(user: TestUser, scene = "story") {
  const { data } = await call("GET", `system/anyTenant/ossToken?scene=${scene}&fileName=s.png`, { token: user.token });
  await SELF.fetch(data.uploadUrl, { method: "PUT", headers: { "content-type": "image/png", "content-length": "4" }, body: "abcd" });
  return data.downloadUrl as string;
}

const post = (user: TestUser, body: Record<string, unknown>) => call("POST", "im/story", { token: user.token, body });
const feed = async (user: TestUser) => (await call("GET", "im/story/feed", { token: user.token })).data as any[];
const status = async (url: string) => {
  const reply = await SELF.fetch(url);
  await reply.arrayBuffer();
  return reply.status;
};
const userDO = (user: TestUser) => env.USERS.get(env.USERS.idFromName(user.uid));
/** Ages a user's stories past 24 hours. */
const expire = (user: TestUser) => env.DB.prepare("UPDATE stories SET expires_at = 1 WHERE user_id = ?").bind(Number(user.uid)).run();

describe("stories", () => {
  it("shows to friends only, and tells the author who viewed", async () => {
    const t = await friends();
    const stranger = await signup("stranger");
    const storyId = (await post(t.author, { content: "good morning" })).data.storyId;
    expect((await feed(stranger)).length).toBe(0);
    expect((await call("PUT", "im/story/view", { token: stranger.token, body: { storyId } })).code).toBe(404);

    expect((await feed(t.a))[0]).toMatchObject({ uid: t.author.uid, hasUnviewed: true, stories: [{ storyId, viewed: false, viewCount: null }] });
    await call("PUT", "im/story/view", { token: t.a.token, body: { storyId } });
    await call("PUT", "im/story/view", { token: t.a.token, body: { storyId } });
    expect((await feed(t.a))[0].hasUnviewed).toBe(false);
    expect((await feed(t.author))[0].stories[0].viewCount).toBe(1);
    const viewers = await call("GET", `im/story/viewers?storyId=${storyId}`, { token: t.author.token });
    expect(viewers.data.map((v: any) => v.uid)).toEqual([t.a.uid]);
    expect((await call("GET", `im/story/viewers?storyId=${storyId}`, { token: t.b.token })).code).toBe(403);

    await call("PUT", "im/user/black", { token: t.author.token, body: { uid: t.a.uid } });
    expect(await feed(t.a)).toEqual([]);
  });

  it("disappears after 24 hours, file included", async () => {
    const t = await friends();
    const url = await upload(t.author);
    expect((await post(t.author, { mediaType: 1, url })).code).toBe(200);
    const served = await SELF.fetch(url);
    await served.arrayBuffer();
    expect(served.headers.get("cache-control")).toBe("private, max-age=300");
    await expire(t.author);
    expect(await feed(t.a)).toEqual([]);
    expect(await runDurableObjectAlarm(userDO(t.author))).toBe(true);
    expect(await status(url)).toBe(404);
    const row = await env.DB.prepare("SELECT media_key, content FROM stories WHERE user_id = ?").bind(Number(t.author.uid)).first();
    expect(row).toEqual({ media_key: null, content: "" });
  });

  it("accepts only the author's own story uploads", async () => {
    const t = await friends();
    expect((await post(t.author, { mediaType: 1, url: await upload(t.author, "chat") })).code).toBe(400);
    expect((await post(t.author, { mediaType: 1, url: await upload(t.a) })).code).toBe(400);
    expect((await post(t.author, { mediaType: 1, url: `${ORIGIN}/files/story/${t.author.uid}/../../chat/x.png` })).code).toBe(400);
    expect((await post(t.author, { mediaType: 0, content: " " })).code).toBe(400);
  });

  it("can be deleted by its author only, and keeps a private copy of reported files", async () => {
    const t = await friends();
    const url = await upload(t.author);
    const storyId = (await post(t.author, { mediaType: 1, url })).data.storyId;
    expect((await call("DELETE", "im/story", { token: t.a.token, body: { storyId } })).code).toBe(404);
    await call("POST", "im/report", { token: t.a.token, body: { targetType: "story", targetId: storyId, reason: "abuse" } });
    expect((await call("DELETE", "im/story", { token: t.author.token, body: { storyId } })).code).toBe(200);
    expect(await status(url)).toBe(404);
    expect(await env.MEDIA.head(`_removed/${url.slice(`${ORIGIN}/files/`.length)}`)).not.toBeNull();
  });

  it("is erased with the account", async () => {
    const t = await friends();
    const url = await upload(t.author);
    await post(t.author, { mediaType: 1, url });
    await call("POST", "im/user/deleteAccount", { token: t.author.token, body: { password: "correct horse battery" } });
    expect(await feed(t.a)).toEqual([]);
    expect(await status(url)).toBe(404);
  });
});
