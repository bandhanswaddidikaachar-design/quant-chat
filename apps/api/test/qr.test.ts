import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { befriend, call, sendText, signup, type TestUser } from "./helpers";

const userPayload = async (user: TestUser) => JSON.parse((await call("GET", "im/qr/user", { token: user.token })).data.payload);
const resolve = (user: TestUser, code: string) => call("POST", "im/qr/resolve", { token: user.token, body: { code } });
const join = (user: TestUser, code: string) => call("POST", "im/qr/join", { token: user.token, body: { code } });

async function group() {
  const owner = await signup("owner");
  const member = await signup("member");
  await befriend(owner, member);
  const roomId = (await call("POST", "im/room/group", { token: owner.token, body: { uidList: [member.uid] } })).data.id as string;
  const code = async () => JSON.parse((await call("GET", `im/qr/group?roomId=${roomId}`, { token: owner.token })).data.payload).code;
  return { owner, member, roomId, code };
}

describe("QR codes", () => {
  it("shows a stranger's profile for a valid code only, and can be revoked", async () => {
    const alice = await signup("alice");
    const bob = await signup("bob");
    const payload = await userPayload(alice);
    expect(payload).toMatchObject({ type: "addFriend", uid: alice.uid });
    expect((await resolve(bob, payload.code)).data).toMatchObject({ kind: "user", uid: alice.uid, name: "alice", isFriend: false });
    expect((await resolve(bob, "0".repeat(32))).code).toBe(404);
    expect((await join(bob, payload.code)).code).toBe(404);
    const stored = await env.DB.prepare("SELECT code_hash FROM qr_codes WHERE created_by = ?").bind(Number(alice.uid)).first<{ code_hash: string }>();
    expect(stored!.code_hash).not.toBe(payload.code);
    await call("DELETE", "im/qr/user", { token: alice.token, body: {} });
    expect((await resolve(bob, payload.code)).code).toBe(404);
  });

  it("lets a code holder join a group, seeing only later messages", async () => {
    const t = await group();
    await sendText(t.owner, t.roomId, "before");
    expect((await call("GET", `im/qr/group?roomId=${t.roomId}`, { token: t.member.token })).code).toBe(403);
    const code = await t.code();
    const guest = await signup("guest");
    expect((await resolve(guest, code)).data).toMatchObject({ kind: "group", roomId: t.roomId, memberNum: 2, isMember: false });
    expect((await join(guest, code)).data).toEqual({ roomId: t.roomId });
    expect((await join(guest, code)).code).toBe(200);
    await sendText(t.owner, t.roomId, "after");
    const sync = await call("POST", "im/chat/msg/list", { token: guest.token, body: {} });
    expect(sync.data.map((m: any) => m.message.body.content)).toEqual(["after"]);

    await call("DELETE", "im/room/group/member", { token: t.owner.token, body: { roomId: t.roomId, uidList: [guest.uid] } });
    expect((await join(guest, code)).code).toBe(404);
  });

  it("stops working for blocked people and after expiry", async () => {
    const t = await group();
    const code = await t.code();
    const guest = await signup("guest");
    await call("PUT", "im/user/black", { token: t.owner.token, body: { uid: guest.uid } });
    expect((await join(guest, code)).code).toBe(404);
    const other = await signup("other");
    await env.DB.prepare("UPDATE qr_codes SET expires_at = 1 WHERE kind = 'group' AND target_id = ?").bind(Number(t.roomId)).run();
    expect((await join(other, code)).code).toBe(404);
  });
});
