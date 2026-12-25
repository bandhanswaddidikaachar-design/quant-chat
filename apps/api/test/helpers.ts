import { env, SELF } from "cloudflare:test";
import { expect } from "vitest";
import { sign } from "../src/crypto";

export const ORIGIN = "https://api.test";
let counter = 0;

export interface Reply<T = any> {
  success: boolean;
  code: number;
  msg: string;
  data: T;
}

export async function call<T = any>(
  method: string,
  path: string,
  options: { body?: unknown; token?: string; ip?: string; headers?: Record<string, string> } = {},
): Promise<Reply<T>> {
  const headers: Record<string, string> = { "content-type": "application/json", ...options.headers };
  if (options.token) headers.token = options.token;
  if (options.ip) headers["cf-connecting-ip"] = options.ip;
  const response = await SELF.fetch(`${ORIGIN}/${path}`, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  return response.json();
}

export async function invite(email: string): Promise<string> {
  const reply = await call("POST", "admin/invite", { body: { email }, headers: { "x-admin-token": "test-admin-token" } });
  expect(reply.code).toBe(200);
  return reply.data.code;
}

export interface TestUser {
  uid: string;
  email: string;
  token: string;
  refreshToken: string;
  clientId: string;
  ip: string;
}

export async function signup(name: string): Promise<TestUser> {
  const n = ++counter;
  const email = `${name}-${n}-${Date.now()}@test.example`;
  const ip = `10.0.${Math.floor(n / 250)}.${n % 250}`;
  const code = await invite(email);
  const password = "correct horse battery";
  const registered = await call("POST", "oauth/anyTenant/registerByEmail", {
    ip,
    body: { email, code, password, confirmPassword: password, nickName: name, avatar: "002", key: "REGISTER_EMAIL", systemType: 2 },
  });
  expect(registered).toMatchObject({ success: true, code: 200 });
  const clientId = `${name}-device-${n}`;
  const login = await call("POST", "oauth/anyTenant/login", {
    ip,
    body: { grantType: "PASSWORD", account: email, password, clientId, deviceType: "PC", systemType: "2" },
  });
  expect(login.code).toBe(200);
  return { uid: login.data.uid, email, token: login.data.token, refreshToken: login.data.refreshToken, clientId, ip };
}

export async function befriend(a: TestUser, b: TestUser): Promise<string> {
  const apply = await call("POST", "im/room/apply/apply", { token: a.token, body: { targetUid: b.uid, msg: "hi" } });
  expect(apply.code).toBe(200);
  const handled = await call("POST", "im/room/apply/handler/apply", { token: b.token, body: { applyId: apply.data.id, state: 1 } });
  expect(handled.code).toBe(200);
  const contact = await call("GET", `im/chat/contact/detail/friend?id=${b.uid}&roomType=2`, { token: a.token });
  return contact.data.roomId;
}

export const sendText = (user: TestUser, roomId: string, content: string, clientMsgId = `T${Math.random()}`) =>
  call("POST", "im/chat/msg", { token: user.token, body: { id: clientMsgId, roomId, msgType: 1, body: { content } } });

export const expiredToken = (user: TestUser) =>
  sign({ uid: Number(user.uid), sid: 1, exp: Date.now() - 1000 }, env.TOKEN_SECRET);

export async function connect(user: TestUser) {
  const response = await SELF.fetch(`${ORIGIN}/api/ws/ws?clientId=${user.clientId}&Token=${user.token}`, {
    headers: { Upgrade: "websocket" },
  });
  expect(response.status).toBe(101);
  const ws = response.webSocket!;
  const frames: any[] = [];
  ws.addEventListener("message", (event) => frames.push(JSON.parse(event.data as string)));
  ws.accept();
  return {
    ws,
    frames,
    /** Waits for the first frame of a type, and removes it. */
    async next(type: string): Promise<any> {
      for (let i = 0; i < 300; i++) {
        const index = frames.findIndex((f) => f.type === type);
        if (index >= 0) return frames.splice(index, 1)[0].data;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      throw new Error(`No ${type} frame; got ${frames.map((f) => f.type).join(",") || "nothing"}`);
    },
    ack(msgId: string) {
      ws.send(JSON.stringify({ type: "15", data: { msgId, timestamp: Date.now() } }));
    },
    async close() {
      ws.close(1000, "bye");
      await new Promise((resolve) => setTimeout(resolve, 50));
    },
  };
}
