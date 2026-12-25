// Two-user proof against a deployed Worker: signup, friend, DM, WebSocket push, reconnect, dedupe.
// Usage: QC_URL=https://quantchat-api.<sub>.workers.dev QC_ADMIN_TOKEN=... node scripts/smoke.mjs
import http from "node:http";
import https from "node:https";

const base = (process.env.QC_URL ?? "").replace(/\/$/, "");
const adminToken = process.env.QC_ADMIN_TOKEN ?? "";
if (!base || !adminToken) throw new Error("Set QC_URL and QC_ADMIN_TOKEN");

const run = Date.now().toString(36);

async function call(method, path, { body, token, headers } = {}) {
  const started = Date.now();
  const response = await fetch(`${base}/${path}`, {
    method,
    headers: { "content-type": "application/json", ...(token ? { token } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const reply = await response.json();
  if (!reply.success) throw new Error(`${method} ${path} -> ${reply.code} ${reply.msg}`);
  return { ...reply, ms: Date.now() - started };
}

const step = (text) => console.log(`ok  ${text}`);
const check = (condition, text) => {
  if (!condition) throw new Error(`FAILED: ${text}`);
  step(text);
};

async function signup(name) {
  const email = `smoke-${name}-${run}@example.com`;
  const password = `pw-${run}-${Math.random().toString(36).slice(2)}`;
  const { data } = await call("POST", "admin/invite", { body: { email }, headers: { "x-admin-token": adminToken } });
  await call("POST", "oauth/anyTenant/registerByEmail", {
    body: { email, code: data.code, password, confirmPassword: password, nickName: name, avatar: "001" },
  });
  const clientId = `smoke-${name}-${run}`;
  const login = await call("POST", "oauth/anyTenant/login", {
    body: { grantType: "PASSWORD", account: email, password, clientId, deviceType: "PC", systemType: "2" },
  });
  step(`signup + login ${name} (uid ${login.data.uid}, login ${login.ms} ms)`);
  return { ...login.data, clientId };
}

function connect(user) {
  const ws = new WebSocket(`${base.replace(/^http/, "ws")}/api/ws/ws?clientId=${user.clientId}&Token=${user.token}`);
  const frames = [];
  ws.addEventListener("message", (event) => frames.push(JSON.parse(event.data)));
  return new Promise((resolve, reject) => {
    ws.addEventListener("error", () => reject(new Error("WebSocket failed")));
    ws.addEventListener("open", () =>
      resolve({
        ws,
        frames,
        async next(type) {
          for (let i = 0; i < 500; i++) {
            const index = frames.findIndex((f) => f.type === type);
            if (index >= 0) return frames.splice(index, 1)[0].data;
            await new Promise((r) => setTimeout(r, 20));
          }
          throw new Error(`Timed out waiting for ${type}`);
        },
        ack: (msgId) => ws.send(JSON.stringify({ type: "15", data: { msgId, timestamp: Date.now() } })),
        close: () =>
          new Promise((done) => {
            ws.addEventListener("close", done);
            ws.close(1000);
          }),
      }),
    );
  });
}

/** HuLa sends a JSON body on GET; fetch() cannot, so use node:http. */
function getWithBody(path, token) {
  const url = new URL(`${base}/${path}`);
  const lib = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const request = lib.request(
      url,
      { method: "GET", headers: { token, "content-type": "application/json", "content-length": "2" } },
      (response) => {
        let text = "";
        response.on("data", (chunk) => (text += chunk));
        response.on("end", () => resolve({ status: response.statusCode, text }));
      },
    );
    request.on("error", reject);
    request.end("{}");
  });
}

const alice = await signup("alice");
const bob = await signup("bob");

const info = await getWithBody("im/user/userInfo", alice.token);
check(info.status === 200 && JSON.parse(info.text).success, "GET with a JSON body is accepted");

let bobSocket = await connect(bob);
const apply = await call("POST", "im/room/apply/apply", { token: alice.token, body: { targetUid: bob.uid, msg: "hi" } });
await bobSocket.next("newApply");
await call("POST", "im/room/apply/handler/apply", { token: bob.token, body: { applyId: apply.data.id, state: 1 } });
const contact = await call("GET", `im/chat/contact/detail/friend?id=${bob.uid}&roomType=2`, { token: alice.token });
const roomId = contact.data.roomId;
step(`friends, direct room ${roomId}`);

const send = (content, id) =>
  call("POST", "im/chat/msg", { token: alice.token, body: { id, roomId, msgType: 1, body: { content } } });

const first = await send("hello bob", `T1-${run}`);
const pushed = await bobSocket.next("receiveMessage");
check(pushed.message.id === first.data.message.id, `WebSocket push of message ${pushed.message.id} (send ${first.ms} ms)`);
bobSocket.ack(pushed.message.id);
bobSocket.ws.send('{"type":"2"}');
await bobSocket.next("3");
step("heartbeat answered");
await bobSocket.close();

const second = await send("sent while you were away", `T2-${run}`);
bobSocket = await connect(bob);
const replayed = await bobSocket.next("receiveMessage");
check(replayed.message.id === second.data.message.id, `reconnect replays missed message ${replayed.message.id}, not the acked one`);
check(Number(second.data.message.id) > Number(first.data.message.id), "message IDs increase");
await bobSocket.close();

const retry = await send("sent while you were away", `T2-${run}`);
check(retry.data.message.id === second.data.message.id, "retried send is deduplicated");
const sync = await call("POST", "im/chat/msg/list", { token: bob.token, body: {} });
check(sync.data.length === 2, `sync returns 2 messages: ${sync.data.map((m) => m.message.body.content).join(" | ")}`);

const refreshed = await call("POST", "oauth/anyTenant/refresh", { body: { refreshToken: alice.refreshToken } });
check(Boolean(refreshed.data.token), "token refresh");

const upload = await call("GET", "system/anyTenant/ossToken?scene=chat&fileName=a.png", { token: alice.token });
const put = await fetch(upload.data.uploadUrl, { method: "PUT", headers: { "content-type": "image/png" }, body: "smoke" });
const file = await fetch(upload.data.downloadUrl);
check(put.status === 200 && (await file.text()) === "smoke", "media upload and download through R2");

await call("PUT", "im/chat/msg/read", { token: bob.token, body: { roomId } });
const reads = await call("GET", `im/chat/msg/read?msgIds=${first.data.message.id}`, { token: alice.token });
check(reads.data[0]?.readCount === 1, "read receipt");

await call("PUT", "im/chat/msg/recall", { token: alice.token, body: { msgId: second.data.message.id, roomId } });
step("recall");

const carol = await signup("carol");
const toCarol = await call("POST", "im/room/apply/apply", { token: alice.token, body: { targetUid: carol.uid, msg: "hi" } });
await call("POST", "im/room/apply/handler/apply", { token: carol.token, body: { applyId: toCarol.data.id, state: 1 } });
const group = await call("POST", "im/room/group", { token: alice.token, body: { uidList: [bob.uid, carol.uid] } });
const sockets = [await connect(bob), await connect(carol)];
await call("POST", "im/chat/msg", {
  token: alice.token,
  body: { id: `G-${run}`, roomId: group.data.id, msgType: 1, body: { content: "hello group" } },
});
for (const socket of sockets) {
  // bob may first receive inbox entries he has not acknowledged yet.
  let got;
  do got = await socket.next("receiveMessage");
  while (got.message.roomId !== group.data.id);
  await socket.close();
}
step("group message pushed to both members");
const members = await call("GET", `im/room/group/listMember?roomId=${group.data.id}`, { token: carol.token });
check(members.data.length === 3, "group member list");

const groupId = group.data.id;
await call("POST", "im/room/announcement/push", { token: alice.token, body: { roomId: groupId, content: "smoke", top: true } });
const notices = await call("GET", `im/room/announcement/list?roomId=${groupId}&current=1&size=10`, { token: carol.token });
check(notices.data.records[0]?.content === "smoke", "announcement");

const marked = first.data.message.id;
await call("PUT", "im/chat/msg/mark", { token: bob.token, body: { msgId: marked, markType: 1, actType: 1 } });
const byId = await call("POST", "im/chat/msg/list", { token: bob.token, body: { msgIds: [marked] } });
check(byId.data[0]?.message.messageMarks["1"]?.count === 1, "reaction");

await call("POST", "im/room/mergeMessage", {
  token: alice.token,
  body: { fromRoomId: roomId, type: 2, roomIds: [groupId], messageIds: [marked] },
});
const seen = await call("POST", "im/chat/msg/list", { token: carol.token, body: {} });
check(seen.data.at(-1).message.type === 9, "forward as chat history");
const expanded = await call("POST", "im/chat/msg/list", { token: carol.token, body: { msgIds: [marked] } });
check(expanded.data[0]?.message.body.content === "hello bob", "recipient can open the forwarded history");

await call("POST", "im/feed/pushFeed", { token: alice.token, body: { content: "smoke moment", mediaType: 0, permission: "open" } });
const moments = await call("POST", "im/feed/list", { token: bob.token, body: { pageSize: 10 } });
const feedId = moments.data.list[0]?.id;
await call("POST", "im/feed/like/toggle", { token: bob.token, body: { feedId, actType: 1 } });
await call("POST", "im/feed/comment/add", { token: bob.token, body: { feedId, content: "nice" } });
const detail = await call("GET", `im/feed/detail?feedId=${feedId}`, { token: alice.token });
check(detail.data.likeCount === 1 && detail.data.commentCount === 1, "moment with like and comment");

await call("POST", "im/report", { token: bob.token, body: { targetType: "feed", targetId: feedId, reason: "smoke" } });
const callerSocket = await connect(alice);
const calleeSocket = await connect(bob);
const frame = (socket, type, data) => socket.ws.send(JSON.stringify({ type, data }));
frame(callerSocket, 5, { roomId, targetUid: bob.uid, isVideo: true });
const ringing = await calleeSocket.next("VideoCallRequest");
check(ringing.callerUid === alice.uid && ringing.isVideo === true, "call rings the other user");
frame(calleeSocket, 6, { roomId, callerUid: alice.uid, accepted: 1 });
await callerSocket.next("CallAccepted");
await calleeSocket.next("CallAccepted");
step("call accepted on both sides");
frame(callerSocket, 14, { roomId, targetUid: bob.uid, signal: '{"sdp":"offer"}', signalType: "offer" });
check((await calleeSocket.next("WEBRTC_SIGNAL")).signalType === "offer", "offer relayed");
frame(calleeSocket, 14, { roomId, targetUid: alice.uid, signal: '{"sdp":"answer"}', signalType: "answer" });
check((await callerSocket.next("WEBRTC_SIGNAL")).signalType === "answer", "answer relayed");
frame(callerSocket, 6, { roomId, callerUid: bob.uid, accepted: 2 });
await calleeSocket.next("DROPPED");
step("hang up reaches the other user");
await callerSocket.close();
await calleeSocket.close();
await call("PUT", "im/user/black", { token: carol.token, body: { uid: alice.uid } });
const blockedSend = await fetch(`${base}/im/chat/msg`, {
  method: "POST",
  headers: { "content-type": "application/json", token: alice.token },
  body: JSON.stringify({
    id: `B-${run}`,
    roomId: (await call("GET", `im/chat/contact/detail/friend?id=${carol.uid}&roomType=2`, { token: alice.token })).data.roomId,
    msgType: 1,
    body: { content: "blocked" },
  }),
});
check((await blockedSend.json()).code === 403, "block stops direct messages");

const init = await call("GET", "system/anyTenant/config/init", { token: alice.token });
check(init.data.iceServer.urls[0].startsWith("stun:"), "config/init offers STUN");

for (const user of [alice, bob, carol]) {
  await call("POST", "admin/user", { body: { uid: user.uid, disabled: true }, headers: { "x-admin-token": adminToken } });
}
step("test accounts disabled");
console.log(`\nAll checks passed against ${base}`);
