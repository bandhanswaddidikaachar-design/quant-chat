import { env, runDurableObjectAlarm } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { befriend, call, connect, signup } from "./helpers";

type Socket = Awaited<ReturnType<typeof connect>>;

async function ring() {
  const alice = await signup("alice");
  const bob = await signup("bob");
  const roomId = await befriend(alice, bob);
  const a = await connect(alice);
  const b = await connect(bob);
  const frame = (socket: Socket, type: number, data: Record<string, unknown>) => socket.ws.send(JSON.stringify({ type, data }));
  const request = () => frame(a, 5, { roomId, targetUid: bob.uid, isVideo: true });
  const respond = (socket: Socket, peer: string, accepted: number) => frame(socket, 6, { roomId, callerUid: peer, accepted });
  const close = async () => {
    await a.close();
    await b.close();
  };
  return { alice, bob, roomId, a, b, frame, request, respond, close };
}

const quiet = () => new Promise((resolve) => setTimeout(resolve, 200));

describe("call signalling", () => {
  it("rings, connects, relays the handshake and hangs up", async () => {
    const t = await ring();
    t.request();
    expect(await t.b.next("VideoCallRequest")).toEqual({
      roomId: t.roomId,
      callerUid: t.alice.uid,
      targetUid: t.bob.uid,
      isVideo: true,
    });
    t.respond(t.b, t.alice.uid, 1);
    expect(await t.a.next("CallAccepted")).toEqual({ uid: t.bob.uid, roomId: t.roomId });
    expect(await t.b.next("CallAccepted")).toEqual({ uid: t.alice.uid, roomId: t.roomId });
    t.frame(t.a, 14, { roomId: t.roomId, targetUid: t.bob.uid, signal: '{"sdp":"x"}', signalType: "offer" });
    expect(await t.b.next("WEBRTC_SIGNAL")).toMatchObject({ callerUid: t.alice.uid, signal: '{"sdp":"x"}', signalType: "offer" });
    t.respond(t.a, t.bob.uid, 2);
    expect(await t.b.next("DROPPED")).toMatchObject({ uid: t.alice.uid });
    await t.close();
  });

  it("reports cancel, reject and no answer", async () => {
    const t = await ring();
    t.request();
    await t.b.next("VideoCallRequest");
    t.respond(t.a, t.bob.uid, 2);
    await t.b.next("CANCEL");

    t.request();
    await t.b.next("VideoCallRequest");
    t.respond(t.b, t.alice.uid, 0);
    await t.a.next("CallRejected");

    t.request();
    await t.b.next("VideoCallRequest");
    expect(await runDurableObjectAlarm(env.ROOMS.get(env.ROOMS.idFromName(t.roomId)))).toBe(true);
    await t.a.next("TIMEOUT");
    await t.b.next("TIMEOUT");
    await t.close();
  });

  it("ignores outsiders, the caller answering for the callee, and blocked users", async () => {
    const t = await ring();
    t.request();
    await t.b.next("VideoCallRequest");
    t.respond(t.a, t.bob.uid, 1);

    const eve = await signup("eve");
    const e = await connect(eve);
    t.frame(e, 14, { roomId: t.roomId, targetUid: t.bob.uid, signal: "{}", signalType: "offer" });
    t.frame(e, 5, { roomId: t.roomId, targetUid: t.bob.uid, isVideo: false });
    await quiet();
    expect([...t.a.frames, ...t.b.frames].filter((f) => ["CallAccepted", "WEBRTC_SIGNAL", "VideoCallRequest"].includes(f.type))).toEqual([]);
    await e.close();

    await call("PUT", "im/user/black", { token: t.bob.token, body: { uid: t.alice.uid } });
    t.request();
    await quiet();
    expect(t.b.frames.filter((f) => f.type === "VideoCallRequest")).toEqual([]);
    await t.close();
  });
});
