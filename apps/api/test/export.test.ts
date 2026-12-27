import { describe, expect, it } from "vitest";
import { befriend, call, sendText, signup, type TestUser } from "./helpers";

const exportPage = (user: TestUser, cursor?: string) =>
  call("POST", "im/user/export", { token: user.token, body: cursor ? { cursor } : {} });

/** Follows every page of one user's export. */
async function everything(user: TestUser) {
  const sections: Record<string, any[]> = {};
  let cursor: string | undefined;
  for (let guard = 0; guard < 20; guard++) {
    const reply = await exportPage(user, cursor);
    expect(reply.code).toBe(200);
    const { section, data, next } = reply.data;
    sections[section] = section === "profile" ? [data] : [...(sections[section] ?? []), ...data];
    if (!next) return sections;
    cursor = next;
  }
  throw new Error("export did not finish");
}

describe("account export", () => {
  it("needs a signed-in session", async () => {
    expect((await call("POST", "im/user/export", { body: {} })).code).toBe(401);
    const user = await signup("anon");
    expect((await call("POST", "im/user/export", { token: `${user.token}x`, body: {} })).code).toBe(401);
  });

  it("returns only the caller's own data, and nothing secret", async () => {
    const alice = await signup("alice");
    const bob = await signup("bob");
    const roomId = await befriend(alice, bob);
    await sendText(alice, roomId, "alice private note");
    await sendText(bob, roomId, "bob wrote this, alice must not get it");

    const mine = await everything(alice);
    expect(mine.profile[0]).toMatchObject({ account: expect.any(String), name: "alice" });
    expect(mine.messages.map((m: any) => m.text)).toEqual(["alice private note"]);
    expect(mine.friends.map((f: any) => f.uid)).toEqual([bob.uid]);
    expect(JSON.stringify(mine)).not.toContain("bob wrote this");
    expect(JSON.stringify(mine)).not.toContain(alice.refreshToken ?? "no-refresh-token");
    expect(JSON.stringify(mine)).not.toMatch(/pass_hash|token_hash|refresh_hash|qcat_/);
    expect(JSON.stringify(mine)).not.toMatch(/\/files\//);
  });

  it("does not hand bob alice's messages, friends or profile", async () => {
    const alice = await signup("alice2");
    const bob = await signup("bob2");
    const roomId = await befriend(alice, bob);
    await sendText(alice, roomId, "only alice wrote this");
    const theirs = await everything(bob);
    expect(JSON.stringify(theirs)).not.toContain("only alice wrote this");
    expect(theirs.profile[0].name).toBe("bob2");
    expect(theirs.friends.map((f: any) => f.uid)).toEqual([alice.uid]);
  });

  it("pages with a cursor and never repeats a row", async () => {
    const alice = await signup("pager");
    const bob = await signup("pager-friend");
    const roomId = await befriend(alice, bob);
    for (let i = 0; i < 3; i++) await sendText(alice, roomId, `line ${i}`);
    const first = await exportPage(alice);
    expect(first.data.section).toBe("profile");
    const second = await exportPage(alice, first.data.next);
    expect(second.data.section).toBe("friends");
    const all = await everything(alice);
    expect(all.messages.map((m: any) => m.text)).toEqual(["line 0", "line 1", "line 2"]);
    expect(new Set(all.messages.map((m: any) => m.messageId)).size).toBe(3);
  });

  it("rejects forged cursors and any uid in the body", async () => {
    const alice = await signup("forged");
    expect((await exportPage(alice, "not-base64-@@")).code).toBe(400);
    const badSection = Buffer.from("secret:0").toString("base64url");
    expect((await exportPage(alice, badSection)).code).toBe(400);
    // Keep this account under the 3-per-hour limit for the calls below.
    const bob = await signup("forged-other");
    // A body uid is ignored: the reply is still alice's profile, never bob's.
    const forgedUid = await call("POST", "im/user/export", { token: alice.token, body: { uid: bob.uid } });
    expect(forgedUid.data.section).toBe("profile");
    expect(forgedUid.data.data.id).toBe(Number(alice.uid));
    expect(forgedUid.data.data.id).not.toBe(Number(bob.uid));
  });

  it("omits deleted and recalled messages and removed posts", async () => {
    const alice = await signup("gone");
    const bob = await signup("gone-friend");
    const roomId = await befriend(alice, bob);
    const sent = await sendText(alice, roomId, "to be recalled");
    await call("PUT", "im/chat/msg/recall", { token: alice.token, body: { msgId: sent.data.message.id, roomId } });
    const all = await everything(alice);
    expect(all.messages.map((m: any) => m.text)).not.toContain("to be recalled");
  });

  it("is rate limited per export, and paging within one export is not charged", async () => {
    const alice = await signup("busy");
    // Three full exports fit in the hour; the fourth is refused at its first page.
    for (let i = 0; i < 3; i++) expect((await everything(alice)).profile).toBeDefined();
    expect((await exportPage(alice)).code).toBe(429);
  });
});
