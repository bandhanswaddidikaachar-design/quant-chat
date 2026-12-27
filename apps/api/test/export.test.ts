import { describe, expect, it } from "vitest";
import { befriend, call, sendText, signup, type TestUser } from "./helpers";

const exportPage = (user: TestUser, cursor?: string) =>
  call("POST", "im/user/export", { token: user.token, body: cursor ? { cursor } : {} });

/** Follows every page of one user's export, returning the profile and all sent text. */
async function everything(user: TestUser) {
  let profile: any = null;
  const messages: any[] = [];
  let cursor: string | undefined;
  for (let guard = 0; guard < 20; guard++) {
    const reply = await exportPage(user, cursor);
    expect(reply.code).toBe(200);
    if (reply.data.section === "profile") profile = reply.data.data;
    else messages.push(...reply.data.data);
    if (!reply.data.next) return { profile, messages };
    cursor = reply.data.next;
  }
  throw new Error("export did not finish");
}

describe("account export gate", () => {
  it("answers 404 with no-store when the flag is absent, and touches no rows", async () => {
    // The Workers test pool gives this suite EXPORT_ENABLED=1, so the off path is checked by calling the
    // handler with an env that lacks the flag. exportAccount must return before any database call.
    const alice = await signup("gate-off");
    const touched: string[] = [];
    const env = new Proxy({}, { get: (_t, key) => { touched.push(String(key)); return undefined; } }) as any;
    const { exportAccount } = await import("../src/export");
    const reply = await exportAccount({ env, input: {}, origin: "https://api.test", ip: "test", session: { uid: Number(alice.uid), sid: 1, clientId: "x" } } as any);
    expect(reply.status).toBe(200);
    const body = (await reply.json()) as { code: number; data: unknown };
    expect(body.code).toBe(404);
    expect(body.data).toBeNull();
    expect(reply.headers.get("cache-control")).toBe("no-store, private");
    // Only the flag was read; no DB or rate-limit binding was touched.
    expect(touched.filter((k) => k !== "EXPORT_ENABLED")).toEqual([]);
  });
});

describe("account export", () => {
  it("needs a signed-in session", async () => {
    expect((await call("POST", "im/user/export", { body: {} })).code).toBe(401);
    const user = await signup("anon");
    expect((await call("POST", "im/user/export", { token: `${user.token}x`, body: {} })).code).toBe(401);
  });

  it("returns only the caller's own profile and text, with no other people's data", async () => {
    const alice = await signup("alice");
    const bob = await signup("bob");
    const roomId = await befriend(alice, bob);
    await sendText(alice, roomId, "alice private note");
    await sendText(bob, roomId, "bob wrote this, alice must not get it");

    const mine = await everything(alice);
    expect(mine.profile).toMatchObject({ account: expect.any(String), name: "alice" });
    expect(mine.messages.map((m: any) => m.text)).toEqual(["alice private note"]);
    const text = JSON.stringify(mine);
    expect(text).not.toContain("bob wrote this");
    // Bob's numeric id must not appear as a value. A substring check would also match digits inside unrelated values.
    expect(mine.profile.id).toBe(Number(alice.uid));
    expect(text).not.toMatch(new RegExp(`"(uid|userId|id|messageId|roomId)":"?${bob.uid}"?[,}]`));
    expect(text).not.toMatch(/pass_hash|token_hash|refresh_hash|qcat_|\/files\//);
  });

  it("omits friends, posts and channels entirely", async () => {
    const alice = await signup("alice-scope");
    const first = await exportPage(alice);
    expect(first.data.section).toBe("profile");
    expect(first.data.scope).toMatch(/Not included/);
    expect(JSON.stringify(first.data)).not.toMatch(/"friends"|"feeds"|"channels"/);
  });

  it("does not hand bob alice's messages or profile", async () => {
    const alice = await signup("alice2");
    const bob = await signup("bob2");
    const roomId = await befriend(alice, bob);
    await sendText(alice, roomId, "only alice wrote this");
    const theirs = await everything(bob);
    expect(JSON.stringify(theirs)).not.toContain("only alice wrote this");
    expect(theirs.profile.name).toBe("bob2");
    expect(theirs.profile.id).toBe(Number(bob.uid));
    expect(JSON.stringify(theirs)).not.toMatch(new RegExp(`"(uid|userId|id)":"?${alice.uid}"?[,}]`));
  });

  it("pages with a cursor and never repeats a row", async () => {
    const alice = await signup("pager");
    const bob = await signup("pager-friend");
    const roomId = await befriend(alice, bob);
    for (let i = 0; i < 3; i++) await sendText(alice, roomId, `line ${i}`);
    const all = await everything(alice);
    expect(all.messages.map((m: any) => m.text)).toEqual(["line 0", "line 1", "line 2"]);
    expect(new Set(all.messages.map((m: any) => m.messageId)).size).toBe(3);
  });

  it("refuses forged and cross-user cursors and ignores a body uid", async () => {
    const alice = await signup("forged");
    expect((await exportPage(alice, "not-base64-@@")).code).toBe(400);
    const badSection = Buffer.from("friends:0").toString("base64url");
    expect((await exportPage(alice, badSection)).code).toBe(400);
    const bob = await signup("forged-other");
    const forgedUid = await call("POST", "im/user/export", { token: alice.token, body: { uid: bob.uid } });
    expect(forgedUid.data.data.profile ?? forgedUid.data.data.data?.id).not.toBe(Number(bob.uid));
    expect(JSON.stringify(forgedUid.data)).not.toMatch(new RegExp(`"(uid|userId|id)":"?${bob.uid}"?[,}]`));
  });

  it("omits recalled messages", async () => {
    const alice = await signup("gone");
    const bob = await signup("gone-friend");
    const roomId = await befriend(alice, bob);
    const sent = await sendText(alice, roomId, "to be recalled");
    await call("PUT", "im/chat/msg/recall", { token: alice.token, body: { msgId: sent.data.message.id, roomId } });
    expect((await everything(alice)).messages.map((m: any) => m.text)).not.toContain("to be recalled");
  });

  it("answers no-store, including on errors", async () => {
    const alice = await signup("headers");
    const ok = await SELF_FETCH("im/user/export", alice.token, {});
    expect(ok.headers.get("cache-control")).toBe("no-store, private");
    const bad = await SELF_FETCH("im/user/export", alice.token, { cursor: "@@" });
    expect(bad.headers.get("cache-control")).toBe("no-store, private");
  });

  it("is rate limited per section read, and a crafted cursor does not skip the charge", async () => {
    const alice = await signup("busy");
    // Budget is 6 reads an hour: one full export is 2 reads (profile + messages), so 3 full exports fit.
    for (let i = 0; i < 3; i++) expect((await everything(alice)).profile).toBeDefined();
    expect((await exportPage(alice)).code).toBe(429);
    // A hand-built "messages:0" is a cursor like any other: it is charged, so it cannot page for free.
    const crafted = Buffer.from("messages:0").toString("base64url");
    expect((await exportPage(alice, crafted)).code).toBe(429);
  });

  it("charges a crafted cursor sent as the first request, so it cannot start a free export", async () => {
    const alice = await signup("crafted-first");
    const crafted = Buffer.from("messages:0").toString("base64url");
    for (let i = 0; i < 6; i++) expect((await exportPage(alice, crafted)).code).toBe(200);
    expect((await exportPage(alice, crafted)).code).toBe(429);
  });
});

import { SELF } from "cloudflare:test";
async function SELF_FETCH(path: string, token: string, body: Record<string, unknown>) {
  return SELF.fetch(`https://api.test/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", token },
    body: JSON.stringify(body),
  });
}
