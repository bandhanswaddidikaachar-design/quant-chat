/**
 * 1:1 call signalling over the existing sockets, following HuLa's frames. Media is peer to peer.
 * One call per direct room, held in that room's Durable Object.
 */
import { userStub, type Env } from "./env";
import { blockedBetween } from "./safety";

export const RING_MS = 45_000;
const MAX_CALL_MS = 4 * 3600_000;

/** Client to server frame types. */
export const CALL_REQUEST = 5;
export const CALL_RESPONSE = 6;
export const CALL_SIGNAL = 14;

interface Call {
  roomId: number;
  caller: number;
  callee: number;
  startedAt: number;
  accepted: boolean;
}

const tell = (env: Env, uid: number, type: string, data: unknown) => userStub(env, uid).notify(type, data);

async function canCall(env: Env, roomId: number, from: number, to: number): Promise<boolean> {
  const friend = await env.DB.prepare(
    `SELECT 1 FROM friends f JOIN rooms r ON r.id = f.room_id JOIN users u ON u.id = f.friend_id
     WHERE f.user_id = ? AND f.friend_id = ? AND f.room_id = ? AND r.dissolved_at IS NULL AND u.status = 0`,
  )
    .bind(from, to, roomId)
    .first();
  return friend !== null && !(await blockedBetween(env.DB, from, to));
}

export async function callFrame(
  storage: DurableObjectStorage,
  env: Env,
  roomId: number,
  uid: number,
  type: number,
  data: Record<string, unknown>,
): Promise<void> {
  if (type === CALL_REQUEST) {
    const target = Number(data.targetUid);
    if (!Number.isSafeInteger(target) || !(await canCall(env, roomId, uid, target))) return;
    const isVideo = data.isVideo === true;
    await storage.put<Call>("call", { roomId, caller: uid, callee: target, startedAt: Date.now(), accepted: false });
    await storage.setAlarm(Date.now() + RING_MS);
    await tell(env, target, "VideoCallRequest", { roomId: String(roomId), callerUid: String(uid), targetUid: String(target), isVideo });
    return;
  }

  const call = await storage.get<Call>("call");
  if (!call || Date.now() - call.startedAt > MAX_CALL_MS || (uid !== call.caller && uid !== call.callee)) return;
  const peer = uid === call.caller ? call.callee : call.caller;

  if (type === CALL_SIGNAL) {
    const { signal, signalType } = data;
    if (typeof signal !== "string" || !["offer", "answer", "candidate"].includes(String(signalType))) return;
    await tell(env, peer, "WEBRTC_SIGNAL", { roomId: String(roomId), callerUid: String(uid), signal, signalType });
    return;
  }

  const status = Number(data.accepted);
  if (status === 1) {
    if (uid !== call.callee || call.accepted) return;
    await storage.put<Call>("call", { ...call, accepted: true });
    await storage.deleteAlarm();
    await tell(env, call.caller, "CallAccepted", { uid: String(call.callee), roomId: String(roomId) });
    await tell(env, call.callee, "CallAccepted", { uid: String(call.caller), roomId: String(roomId) });
    return;
  }
  // -1 timed out, 0 rejected, 2 or 3 hung up.
  if (![-1, 0, 2, 3].includes(status)) return;
  await storage.delete("call");
  await storage.deleteAlarm();
  const event = status === 0 ? "CallRejected" : status === -1 ? "TIMEOUT" : call.accepted ? "DROPPED" : "CANCEL";
  await tell(env, peer, event, { uid: String(uid), roomId: String(roomId) });
}

/** Nobody answered. */
export async function callTimeout(storage: DurableObjectStorage, env: Env): Promise<void> {
  const call = await storage.get<Call>("call");
  if (!call || call.accepted) return;
  await storage.delete("call");
  await tell(env, call.caller, "TIMEOUT", { uid: String(call.callee), roomId: String(call.roomId) });
  await tell(env, call.callee, "TIMEOUT", { uid: String(call.caller), roomId: String(call.roomId) });
}
