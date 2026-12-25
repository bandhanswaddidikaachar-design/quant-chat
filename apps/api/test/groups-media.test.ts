import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { befriend, call, connect, ORIGIN, sendText, signup } from "./helpers";

async function group() {
  const owner = await signup("owner");
  const bob = await signup("bob");
  const carol = await signup("carol");
  await befriend(owner, bob);
  await befriend(owner, carol);
  const created = await call("POST", "im/room/group", { token: owner.token, body: { uidList: [bob.uid, carol.uid] } });
  expect(created.code).toBe(200);
  return { owner, bob, carol, roomId: created.data.id as string };
}

describe("groups", () => {
  it("creates a group, fans out messages and lists members", async () => {
    const { owner, bob, carol, roomId } = await group();
    const sockets = [await connect(bob), await connect(carol)];
    await sendText(owner, roomId, "hello group");
    for (const socket of sockets) expect((await socket.next("receiveMessage")).message.body.content).toBe("hello group");
    for (const socket of sockets) await socket.close();

    const members = await call("GET", `im/room/group/listMember?roomId=${roomId}`, { token: bob.token });
    expect(members.data.map((m: any) => m.roleId)).toEqual([1, 3, 3]);
    expect(members.data[0]).toMatchObject({ uid: owner.uid, lastOptTime: expect.any(Number), name: "owner" });
    expect((await call("GET", "im/room/group/list", { token: bob.token })).data[0]).toMatchObject({ roomId, memberNum: 3 });
  });

  it("enforces roles and removes access", async () => {
    const { owner, bob, carol, roomId } = await group();
    const kick = (token: string, uid: string) => call("DELETE", "im/room/group/member", { token, body: { roomId, uidList: [uid] } });
    expect((await kick(bob.token, carol.uid)).code).toBe(403);
    expect((await kick(owner.token, carol.uid)).code).toBe(200);
    expect((await sendText(carol, roomId, "am I still in?")).code).toBe(403);
    expect((await call("GET", `im/room/group/listMember?roomId=${roomId}`, { token: carol.token })).code).toBe(403);
  });

  it("only shows new members what is sent after they join", async () => {
    const { owner, roomId } = await group();
    await sendText(owner, roomId, "before");
    const dave = await signup("dave");
    await befriend(owner, dave);
    await call("POST", "im/room/group/member", { token: owner.token, body: { roomId, uidList: [dave.uid] } });
    await sendText(owner, roomId, "after");
    const sync = await call("POST", "im/chat/msg/list", { token: dave.token, body: {} });
    expect(sync.data.map((m: any) => m.message.body.content)).toEqual(["after"]);
  });
});

describe("recall", () => {
  it("lets the sender and the group owner recall, and hides the content", async () => {
    const { owner, bob, carol, roomId } = await group();
    const sent = await sendText(bob, roomId, "oops");
    const msgId = sent.data.message.id;
    const recall = (token: string) => call("PUT", "im/chat/msg/recall", { token, body: { msgId, roomId } });
    expect((await recall(carol.token)).code).toBe(403);
    const socket = await connect(carol);
    expect((await recall(owner.token)).code).toBe(200);
    expect(await socket.next("msgRecall")).toEqual({ msgId, roomId, recallUid: owner.uid });
    await socket.close();
    const sync = await call("POST", "im/chat/msg/list", { token: carol.token, body: {} });
    expect(sync.data[0].message).toMatchObject({ type: 2 });
    expect(JSON.stringify(sync.data)).not.toContain("oops");
  });

  it("closes the recall window after two minutes", async () => {
    const { bob, roomId } = await group();
    const msgId = (await sendText(bob, roomId, "old")).data.message.id;
    await env.DB.prepare("UPDATE messages SET created_at = created_at - 121000 WHERE id = ?").bind(Number(msgId)).run();
    expect((await call("PUT", "im/chat/msg/recall", { token: bob.token, body: { msgId, roomId } })).code).toBe(403);
  });
});

describe("media", () => {
  it("uploads through a signed link and serves the file safely", async () => {
    const user = await signup("media");
    const token = await call("GET", "system/anyTenant/ossToken?scene=chat&fileName=a.png", { token: user.token });
    const { uploadUrl, downloadUrl } = token.data;
    expect(downloadUrl.startsWith(`${ORIGIN}/files/chat/${user.uid}/`)).toBe(true);
    const put = () =>
      SELF.fetch(uploadUrl, { method: "PUT", headers: { "content-type": "image/png", "content-length": "4" }, body: "abcd" });
    expect((await put()).status).toBe(200);
    expect((await put()).status).toBe(409);
    const file = await SELF.fetch(downloadUrl);
    expect(await file.text()).toBe("abcd");
    expect(file.headers.get("content-type")).toBe("image/png");
    expect(file.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("never serves uploaded HTML inline, and rejects forged links", async () => {
    const user = await signup("html");
    const { data } = await call("GET", "system/anyTenant/ossToken?fileName=a.html", { token: user.token });
    await SELF.fetch(data.uploadUrl, { method: "PUT", headers: { "content-type": "text/html", "content-length": "3" }, body: "<b>" });
    const file = await SELF.fetch(data.downloadUrl);
    expect(file.headers.get("content-type")).toBe("application/octet-stream");
    expect(file.headers.get("content-disposition")).toBe("attachment");
    await file.arrayBuffer();
    const forged = await SELF.fetch(`${ORIGIN}/upload/${user.token}`, { method: "PUT", body: "x" });
    expect(forged.status).toBe(403);
  });
});
