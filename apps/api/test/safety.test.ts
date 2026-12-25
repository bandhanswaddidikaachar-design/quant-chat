import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { befriend, call, connect, sendText, signup, type TestUser } from "./helpers";

const admin = (path: string, body: unknown) =>
  call("POST", path, { body, headers: { "x-admin-token": "test-admin-token" } });

async function pair() {
  const alice = await signup("alice");
  const bob = await signup("bob");
  return { alice, bob, roomId: await befriend(alice, bob) };
}

const sync = async (token: string) => (await call("POST", "im/chat/msg/list", { token, body: {} })).data as any[];

async function upload(user: TestUser, scene = "chat") {
  const { data } = await call("GET", `system/anyTenant/ossToken?scene=${scene}&fileName=a.png`, { token: user.token });
  const put = () =>
    SELF.fetch(data.uploadUrl, { method: "PUT", headers: { "content-type": "image/png", "content-length": "4" }, body: "abcd" });
  expect((await put()).status).toBe(200);
  return { url: data.downloadUrl as string, put };
}

describe("block", () => {
  it("stops messages and requests both ways until unblocked", async () => {
    const { alice, bob, roomId } = await pair();
    await call("PUT", "im/user/black", { token: bob.token, body: { uid: alice.uid } });
    expect((await sendText(alice, roomId, "hello?")).code).toBe(403);
    expect((await sendText(bob, roomId, "bye")).code).toBe(403);
    await env.DB.prepare("INSERT INTO messages (room_id, sender_id, client_msg_id, type, body, created_at) VALUES (?, ?, 'seed', 1, '{\"content\":\"x\"}', ?)")
      .bind(Number(roomId), Number(bob.uid), Date.now())
      .run();
    const seeded = await env.DB.prepare("SELECT MAX(id) AS id FROM messages").first<{ id: number }>();
    const react = await call("PUT", "im/chat/msg/mark", { token: alice.token, body: { msgId: String(seeded!.id), markType: 1, actType: 1 } });
    expect(react.code).toBe(403);
    expect((await call("GET", "im/user/black/list", { token: bob.token })).data[0].uid).toBe(alice.uid);
    expect((await call("GET", `im/user/friend/search?key=${bob.email}`, { token: alice.token })).data).toEqual([]);
    expect((await call("POST", "im/room/group", { token: alice.token, body: { uidList: [bob.uid] } })).code).toBe(403);
    await call("DELETE", "im/user/black", { token: bob.token, body: { uid: alice.uid } });
    expect((await sendText(alice, roomId, "back")).code).toBe(200);
  });

  it("is what the chat screen's shield switch does", async () => {
    const { alice, bob, roomId } = await pair();
    await call("POST", "im/chat/setShield", { token: bob.token, body: { roomId, state: true } });
    expect((await sendText(alice, roomId, "x")).code).toBe(403);
    await call("POST", "im/chat/setShield", { token: bob.token, body: { roomId, state: false } });
    expect((await sendText(alice, roomId, "y")).code).toBe(200);
  });
});

describe("report and takedown", () => {
  it("records what the reporter saw and lets the operator remove it", async () => {
    const { alice, bob, roomId } = await pair();
    const file = await upload(alice);
    const sent = await call("POST", "im/chat/msg", {
      token: alice.token,
      body: { id: "I1", roomId, msgType: 3, body: { url: file.url, width: 1, height: 1, size: 4 } },
    });
    const msgId = sent.data.message.id;
    const eve = await signup("eve");
    const report = (token: string) =>
      call("POST", "im/report", { token, body: { targetType: "message", targetId: msgId, reason: "abuse" } });
    expect((await report(eve.token)).code).toBe(404);
    expect((await report(bob.token)).code).toBe(200);

    const list = await admin("admin/reports", {});
    const mine = list.data.find((r: any) => r.target_id === Number(msgId));
    expect(mine.snapshot.body).toContain(file.url);

    expect((await call("POST", "admin/message/remove", { body: { msgId }, headers: { "x-admin-token": "no" } })).code).toBe(403);
    expect((await admin("admin/message/remove", { msgId })).code).toBe(200);
    expect((await sync(bob.token))[0].message).toMatchObject({ type: 2, body: { content: "This message was removed by a moderator" } });
    expect((await SELF.fetch(file.url)).status).toBe(404);
    expect((await SELF.fetch(file.url.replace("/files/", "/files/_removed/"))).status).toBe(404);
    expect((await file.put()).status).toBe(409);

    expect((await admin("admin/report/resolve", { id: mine.id, status: 1 })).code).toBe(200);
  });
});

describe("account deletion", () => {
  it("needs the password, then erases the account and hands the group on", async () => {
    const { alice, bob, roomId } = await pair();
    await sendText(alice, roomId, "kept for bob");
    const groupId = (await call("POST", "im/room/group", { token: alice.token, body: { uidList: [bob.uid] } })).data.id;
    const socket = await connect(bob);
    const remove = (password: string) => call("POST", "im/user/deleteAccount", { token: alice.token, body: { password } });
    expect((await remove("wrong password")).code).toBe(400);
    expect((await remove("correct horse battery")).code).toBe(200);
    await socket.next("deleteFriend");
    await socket.close();

    expect((await call("GET", "im/user/userInfo", { token: alice.token })).code).toBe(401);
    const login = await call("POST", "oauth/anyTenant/login", {
      body: { account: alice.email, password: "correct horse battery", clientId: alice.clientId },
    });
    expect(login.code).toBe(400);
    const row = await env.DB.prepare("SELECT email, name, pass_hash FROM users WHERE id = ?").bind(Number(alice.uid)).first();
    expect(row).toEqual({ email: `deleted:${alice.uid}`, name: "Deleted user", pass_hash: "" });
    expect((await call("GET", "im/user/friend/page", { token: bob.token })).data.list).toEqual([]);
    expect((await call("GET", "im/room/group/list", { token: bob.token })).data[0]).toMatchObject({ roomId: groupId, roleId: 1, memberNum: 1 });
    expect((await sync(bob.token))[0].fromUser.nickname).toBe("Deleted user");

    await admin("admin/user", { uid: alice.uid, disabled: false });
    const status = await env.DB.prepare("SELECT status FROM users WHERE id = ?").bind(Number(alice.uid)).first();
    expect(status).toEqual({ status: 2 });
  });
});

describe("account deletion and pictures", () => {
  it("keeps a group picture the deleted user uploaded, and removes unused avatars", async () => {
    const { alice, bob } = await pair();
    const roomId = (await call("POST", "im/room/group", { token: alice.token, body: { uidList: [bob.uid] } })).data.id;
    const groupPicture = await upload(alice, "avatar");
    const ownPicture = await upload(alice, "avatar");
    await call("POST", "im/room/updateRoomInfo", { token: alice.token, body: { id: roomId, avatar: groupPicture.url } });
    await call("POST", "im/user/avatar", { token: alice.token, body: { avatar: ownPicture.url } });
    const removed = await call("POST", "im/user/deleteAccount", { token: alice.token, body: { password: "correct horse battery" } });
    expect(removed.code).toBe(200);
    const kept = await SELF.fetch(groupPicture.url);
    expect(kept.status).toBe(200);
    await kept.arrayBuffer();
    expect((await SELF.fetch(ownPicture.url)).status).toBe(404);
  });
});

describe("limits", () => {
  it("does not let many addresses lock out a device that signed in before", async () => {
    const user = await signup("locked");
    const login = (ip: string, password: string, clientId: string) =>
      call("POST", "oauth/anyTenant/login", { ip, body: { account: user.email, password, clientId } });
    // The account-wide window is 100 an hour; fill it from eleven addresses.
    for (let ip = 0; ip < 11; ip++) {
      for (let i = 0; i < 10; i++) await login(`10.8.0.${ip}`, "wrong-password", "stranger");
    }
    expect((await login("10.8.1.1", "correct horse battery", "stranger")).code).toBe(429);
    expect((await login("10.8.1.2", "correct horse battery", user.clientId)).code).toBe(200);
  }, 180_000);

  it("limits forwarding by the number of deliveries", async () => {
    const { alice, bob, roomId } = await pair();
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) ids.push((await sendText(bob, roomId, `m${i}`)).data.message.id);
    const groupId = Number((await call("POST", "im/room/group", { token: alice.token, body: { uidList: [bob.uid] } })).data.id);
    // Pad the group so that one forward exceeds the budget without creating 200 accounts.
    await env.DB.prepare(
      "WITH RECURSIVE n(x) AS (SELECT 1000000 UNION ALL SELECT x + 1 FROM n WHERE x < 1000200) INSERT INTO members (room_id, user_id, joined_at) SELECT ?, x, 0 FROM n",
    )
      .bind(groupId)
      .run();
    const reply = await call("POST", "im/room/mergeMessage", {
      token: alice.token,
      body: { fromRoomId: roomId, type: 1, roomIds: [String(groupId)], messageIds: ids },
    });
    expect(reply.code).toBe(429);
  });
});
