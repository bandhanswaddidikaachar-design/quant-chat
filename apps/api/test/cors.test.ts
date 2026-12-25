import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { connect, ORIGIN, signup } from "./helpers";

const WEB = "https://quantchat-web.quantrinity.workers.dev";

describe("CORS", () => {
  it("answers preflights for the web app and local development only", async () => {
    const preflight = (origin: string) =>
      SELF.fetch(`${ORIGIN}/im/chat/msg`, { method: "OPTIONS", headers: { origin, "access-control-request-method": "POST" } });
    for (const origin of [WEB, "http://localhost:5173", "http://127.0.0.1:8787"]) {
      const reply = await preflight(origin);
      expect(reply.status).toBe(204);
      expect(reply.headers.get("access-control-allow-origin")).toBe(origin);
      expect(reply.headers.get("access-control-allow-headers")).toContain("token");
    }
    for (const origin of ["https://evil.example", `${WEB}.evil.example`, "http://localhost.evil.example"]) {
      const reply = await preflight(origin);
      expect(reply.headers.get("access-control-allow-origin")).toBeNull();
    }
  });

  it("lets the web app read replies, including errors, and leaves others alone", async () => {
    const user = await signup("web");
    const get = async (origin: string, token: string) => {
      const reply = await SELF.fetch(`${ORIGIN}/im/user/userInfo`, { headers: { origin, token } });
      await reply.arrayBuffer();
      return reply.headers.get("access-control-allow-origin");
    };
    expect(await get(WEB, user.token)).toBe(WEB);
    expect(await get(WEB, "bad")).toBe(WEB);
    expect(await get("https://evil.example", user.token)).toBeNull();
  });

  it("does not disturb the WebSocket upgrade", async () => {
    const socket = await connect(await signup("websocket"));
    await socket.close();
  });
});
