import { describe, expect, it } from "vitest";
import { befriend, call, connect, ORIGIN, sendText, signup } from "./helpers";

async function pair() {
  const alice = await signup("alice");
  const bob = await signup("bob");
  return { alice, bob, roomId: await befriend(alice, bob) };
}

const sync = async (token: string, msgIds?: string[]) =>
  (await call("POST", "im/chat/msg/list", { token, body: msgIds ? { msgIds } : {} })).data as any[];

describe("recall and quotes", () => {
  it("removes recalled text from replies, in history and in the replay", async () => {
    const { alice, bob, roomId } = await pair();
    await (await connect(bob)).close();
    const original = await sendText(alice, roomId, "very secret words");
    const msgId = original.data.message.id;
    const reply = await call("POST", "im/chat/msg", {
      token: bob.token,
      body: { id: "R1", roomId, msgType: 1, body: { content: "noted", replyMsgId: msgId } },
    });
    expect(reply.data.message.body.reply.body).toBe("very secret words");
    const quoting = await call("POST", "im/chat/msg", {
      token: alice.token,
      body: { id: "R2", roomId, msgType: 1, body: { content: "again", replyMsgId: msgId } },
    });
    expect(quoting.code).toBe(200);
    await call("PUT", "im/chat/msg/recall", { token: alice.token, body: { msgId, roomId } });

    expect(JSON.stringify(await sync(bob.token))).not.toContain("very secret words");
    const socket = await connect(bob);
    // Bob's inbox keeps both replies; the recalled original is gone.
    const replayed = [await socket.next("receiveMessage"), await socket.next("receiveMessage")];
    expect(replayed.map((m) => m.message.body.content)).toEqual(["noted", "again"]);
    expect(JSON.stringify(replayed)).not.toContain("very secret words");
    await socket.close();
  });
});

describe("reactions", () => {
  it("adds, counts, pushes and removes", async () => {
    const { alice, bob, roomId } = await pair();
    const msgId = (await sendText(alice, roomId, "like me")).data.message.id;
    const socket = await connect(alice);
    const mark = (actType: number) => call("PUT", "im/chat/msg/mark", { token: bob.token, body: { msgId, markType: 3, actType } });
    expect((await mark(1)).code).toBe(200);
    expect(await socket.next("msgMarkItem")).toEqual({
      markList: [{ uid: bob.uid, msgId, markType: 3, markCount: 1, actType: 1 }],
    });
    await socket.close();
    expect((await sync(bob.token))[0].message.messageMarks).toEqual({ "3": { count: 1, userMarked: true } });
    expect((await sync(alice.token))[0].message.messageMarks["3"].userMarked).toBe(false);
    await mark(2);
    expect((await sync(bob.token))[0].message.messageMarks).toEqual({});

    const eve = await signup("eve");
    const outsider = await call("PUT", "im/chat/msg/mark", { token: eve.token, body: { msgId, markType: 1, actType: 1 } });
    expect(outsider.code).toBe(403);
  });
});

describe("announcements", () => {
  it("lets moderators write and members read", async () => {
    const { alice, bob } = await pair();
    const roomId = (await call("POST", "im/room/group", { token: alice.token, body: { uidList: [bob.uid] } })).data.id;
    const push = (token: string) => call("POST", "im/room/announcement/push", { token, body: { roomId, content: "Rules", top: true } });
    expect((await push(bob.token)).code).toBe(403);
    expect((await push(alice.token)).code).toBe(200);
    const list = await call("GET", `im/room/announcement/list?roomId=${roomId}&current=1&size=10`, { token: bob.token });
    expect(list.data.records[0]).toMatchObject({ roomId, uid: alice.uid, content: "Rules", top: true });
    const announcementId = list.data.records[0].id;
    expect((await call("POST", `im/room/announcement/delete?id=${announcementId}`, { token: bob.token, body: {} })).code).toBe(403);
    const eve = await signup("eve");
    const peek = await call("GET", `im/room/announcement?roomId=${roomId}&announcementId=${announcementId}`, { token: eve.token });
    expect(peek.code).toBe(403);
  });
});

describe("forwarding", () => {
  it("forwards single messages and chat history, readable only by the recipients", async () => {
    const { alice, bob, roomId } = await pair();
    const carol = await signup("carol");
    const toCarol = await befriend(alice, carol);
    const first = (await sendText(bob, roomId, "first")).data.message.id;
    const second = (await sendText(alice, roomId, "second")).data.message.id;
    const forward = (token: string, type: number) =>
      call("POST", "im/room/mergeMessage", {
        token,
        body: { fromRoomId: roomId, type, roomIds: [toCarol], messageIds: [first, second] },
      });

    expect((await forward(carol.token, 1)).code).toBe(403);
    expect(await sync(carol.token, [first])).toEqual([]);

    expect((await forward(alice.token, 1)).code).toBe(200);
    expect((await sync(carol.token)).map((m) => m.message.body.content)).toEqual(["first", "second"]);

    expect((await forward(alice.token, 2)).code).toBe(200);
    const merged = (await sync(carol.token)).at(-1).message;
    expect(merged.type).toBe(9);
    expect(merged.body.body.map((b: any) => b.messageId)).toEqual([first, second]);
    expect((await sync(carol.token, [first, second])).map((m) => m.message.body.content)).toEqual(["first", "second"]);

    const forged = await call("POST", "im/chat/msg", {
      token: carol.token,
      body: { id: "X", roomId: toCarol, msgType: 9, body: { body: [{ messageId: "1" }] } },
    });
    expect(forged.code).toBe(400);
  });
});

describe("stickers, location and startup", () => {
  it("saves stickers from this server only", async () => {
    const user = await signup("sticker");
    const add = (expressionUrl: string) => call("POST", "im/user/emoji", { token: user.token, body: { expressionUrl } });
    expect((await add("https://evil.example/x.png")).code).toBe(400);
    const saved = await add(`${ORIGIN}/files/emoji/1/a.png`);
    expect((await call("GET", "im/user/emoji/list", { token: user.token })).data).toHaveLength(1);
    await call("DELETE", "im/user/emoji", { token: user.token, body: { id: saved.data.id } });
    expect((await call("GET", "im/user/emoji/list", { token: user.token })).data).toEqual([]);
  });

  it("accepts location messages and offers a STUN server", async () => {
    const { alice, roomId } = await pair();
    const sent = await call("POST", "im/chat/msg", {
      token: alice.token,
      body: { id: "L1", roomId, msgType: 18, body: { latitude: "28.6", longitude: "77.2", address: "Delhi", timestamp: 1 } },
    });
    expect(sent.data.message.body.address).toBe("Delhi");
    const init = await call("GET", "system/anyTenant/config/init", { token: alice.token });
    expect(init.data.iceServer.urls[0]).toMatch(/^stun:/);
  });
});
