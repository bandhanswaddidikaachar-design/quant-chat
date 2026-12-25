import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { call, connect, expiredToken, invite, sendText, signup, befriend } from "./helpers";

describe("signup, login and tokens", () => {
  it("refuses signup without a valid invite, and uses each invite once", async () => {
    const body = { email: "nobody@test.example", code: "AAAAAA", password: "password123", nickName: "n" };
    expect((await call("POST", "oauth/anyTenant/registerByEmail", { body, ip: "10.9.0.1" })).code).toBe(403);
    const code = await invite(body.email);
    expect((await call("POST", "oauth/anyTenant/registerByEmail", { body: { ...body, code }, ip: "10.9.0.1" })).code).toBe(200);
    expect((await call("POST", "oauth/anyTenant/registerByEmail", { body: { ...body, code }, ip: "10.9.0.1" })).code).toBe(403);
    const stored = await env.DB.prepare("SELECT pass_hash FROM users WHERE email = ?").bind(body.email).first<{ pass_hash: string }>();
    expect(stored!.pass_hash).toMatch(/^scrypt\$/);
  });

  it("protects the invite route", async () => {
    const reply = await call("POST", "admin/invite", { body: { email: "x@test.example" }, headers: { "x-admin-token": "wrong" } });
    expect(reply.code).toBe(403);
  });

  it("rejects a wrong password and rate limits guessing", async () => {
    const user = await signup("guess");
    const attempt = () =>
      call("POST", "oauth/anyTenant/login", { ip: "10.9.0.2", body: { account: user.email, password: "wrong-pass", clientId: "c" } });
    expect((await attempt()).code).toBe(400);
    for (let i = 0; i < 9; i++) await attempt();
    expect((await attempt()).code).toBe(429);
    const owner = await call("POST", "oauth/anyTenant/login", {
      ip: "10.9.0.3",
      body: { account: user.email, password: "correct horse battery", clientId: "owner" },
    });
    expect(owner.code).toBe(200);
  });

  it("answers 406 for an expired token, 401 for a bad one, and refreshes", async () => {
    const user = await signup("tok");
    expect((await call("GET", "im/user/userInfo", { token: expiredToken(user) })).code).toBe(406);
    expect((await call("GET", "im/user/userInfo", { token: `${user.token}x` })).code).toBe(401);
    const refreshed = await call("POST", "oauth/anyTenant/refresh", { body: { refreshToken: user.refreshToken } });
    expect(refreshed.success).toBe(true);
    const info = await call("GET", "im/user/userInfo", { token: refreshed.data.token });
    expect(info.data).toMatchObject({ uid: user.uid, name: "tok", avatar: "002" });
  });

  it("revokes the session on logout", async () => {
    const user = await signup("out");
    await call("POST", "oauth/anyUser/logout", { token: user.token, body: { autoLogin: false } });
    expect((await call("GET", "im/user/userInfo", { token: user.token })).code).toBe(401);
    expect((await call("POST", "oauth/anyTenant/refresh", { body: { refreshToken: user.refreshToken } })).code).toBe(401);
  });

  it("edits the profile", async () => {
    const user = await signup("prof");
    await call("PUT", "im/user/info", { token: user.token, body: { name: "New name", sex: 2 } });
    expect((await call("GET", "im/user/userInfo", { token: user.token })).data).toMatchObject({ name: "New name", sex: 2 });
  });
});

describe("direct messages", () => {
  it("delivers over WebSocket, syncs, and replays unacknowledged messages on reconnect", async () => {
    const alice = await signup("alice");
    const bob = await signup("bob");
    const bobSocket = await connect(bob);
    const roomId = await befriend(alice, bob);

    const first = await sendText(alice, roomId, "one");
    expect(first.data.message).toMatchObject({ roomId, type: 1, body: { content: "one" }, messageMarks: {} });
    expect(first.data.fromUser.uid).toBe(alice.uid);
    const pushed = await bobSocket.next("receiveMessage");
    expect(pushed.message.id).toBe(first.data.message.id);
    bobSocket.ack(pushed.message.id);
    await bobSocket.close();

    const second = await sendText(alice, roomId, "two");
    expect(Number(second.data.message.id)).toBeGreaterThan(Number(first.data.message.id));

    const again = await connect(bob);
    expect((await again.next("receiveMessage")).message.id).toBe(second.data.message.id);
    expect(again.frames.filter((f) => f.type === "receiveMessage")).toHaveLength(0);
    await again.close();

    const sync = await call("POST", "im/chat/msg/list", { token: bob.token, body: {} });
    expect(sync.data.map((m: any) => m.message.body.content)).toEqual(["one", "two"]);
    const contacts = await call("GET", "im/chat/contact/list", { token: bob.token });
    expect(contacts.data[0]).toMatchObject({ roomId, type: 2, detailId: alice.uid, unreadCount: 2, text: "two" });
    await call("PUT", "im/chat/msg/read", { token: bob.token, body: { roomId } });
    expect((await call("GET", "im/chat/contact/list", { token: bob.token })).data[0].unreadCount).toBe(0);
    const reads = await call("GET", `im/chat/msg/read?msgIds=${first.data.message.id}`, { token: alice.token });
    expect(reads.data).toEqual([{ msgId: first.data.message.id, readCount: 1, unReadCount: 0 }]);
  });

  it("answers the heartbeat", async () => {
    const socket = await connect(await signup("beat"));
    socket.ws.send('{"type":"2"}');
    await socket.next("3");
    await socket.close();
  });

  it("does not duplicate a retried send", async () => {
    const alice = await signup("alice");
    const bob = await signup("bob");
    const roomId = await befriend(alice, bob);
    const a = await sendText(alice, roomId, "once", "T1");
    const b = await sendText(alice, roomId, "once", "T1");
    expect(b.data.message.id).toBe(a.data.message.id);
    expect((await call("POST", "im/chat/msg/list", { token: bob.token, body: {} })).data).toHaveLength(1);
  });

  it("keeps outsiders out and validates type and body", async () => {
    const alice = await signup("alice");
    const bob = await signup("bob");
    const eve = await signup("eve");
    const roomId = await befriend(alice, bob);
    const sent = await sendText(alice, roomId, "secret");

    expect((await sendText(eve, roomId, "intrude")).code).toBe(403);
    expect((await call("POST", "im/chat/msg/list", { token: eve.token, body: {} })).data).toEqual([]);
    expect((await call("POST", "im/chat/msg/list", { token: eve.token, body: { msgIds: [sent.data.message.id] } })).data).toEqual([]);

    const send = (msgType: number, body: unknown) =>
      call("POST", "im/chat/msg", { token: alice.token, body: { id: `T${Math.random()}`, roomId, msgType, body } });
    expect((await send(8, { content: "fake system notice" })).code).toBe(400);
    expect((await send(1, { content: "x".repeat(1025) })).code).toBe(400);
    expect((await send(1, { content: "" })).code).toBe(400);
    expect((await send(3, { url: "https://evil.example/a.png", width: 1, height: 1, size: 1 })).code).toBe(400);
  });

  it("hides a deleted chat until the next message", async () => {
    const alice = await signup("alice");
    const bob = await signup("bob");
    const roomId = await befriend(alice, bob);
    const hidden = async () => (await call("GET", "im/chat/contact/list", { token: bob.token })).data[0].hide;
    expect((await call("DELETE", "im/chat/delete", { token: bob.token, body: { roomId } })).code).toBe(200);
    expect(await hidden()).toBe(true);
    await sendText(alice, roomId, "back");
    expect(await hidden()).toBe(false);
  });

  it("stops messages after a friend is removed", async () => {
    const alice = await signup("alice");
    const bob = await signup("bob");
    const roomId = await befriend(alice, bob);
    await call("DELETE", "im/user/friend", { token: bob.token, body: { targetUid: alice.uid } });
    expect((await sendText(alice, roomId, "still there?")).code).toBe(403);
  });

  it("only lets the recipient accept a friend request", async () => {
    const alice = await signup("alice");
    const bob = await signup("bob");
    const apply = await call("POST", "im/room/apply/apply", { token: alice.token, body: { targetUid: bob.uid, msg: "" } });
    const self = await call("POST", "im/room/apply/handler/apply", { token: alice.token, body: { applyId: apply.data.id, state: 1 } });
    expect(self.code).toBe(404);
    const page = await call("GET", "im/room/notice/page?pageNo=1&pageSize=30&applyType=friend&click=false", { token: bob.token });
    expect(page.data.list[0]).toMatchObject({ applyId: apply.data.id, senderId: alice.uid, status: 0 });
  });
});
