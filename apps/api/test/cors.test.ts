import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { call, connect, ORIGIN, signup } from "./helpers";

const WEB = "https://quantchat-web.quantrinity.workers.dev";
const CUSTOM = "https://quantchat.quantrinity.in";

describe("CORS", () => {
  it("answers preflights for the web app and local development only", async () => {
    const preflight = (origin: string) =>
      SELF.fetch(`${ORIGIN}/im/chat/msg`, { method: "OPTIONS", headers: { origin, "access-control-request-method": "POST" } });
    for (const origin of [WEB, CUSTOM, "http://localhost:5173", "http://127.0.0.1:8787"]) {
      const reply = await preflight(origin);
      expect(reply.status).toBe(204);
      expect(reply.headers.get("access-control-allow-origin")).toBe(origin);
      expect(reply.headers.get("access-control-allow-headers")).toContain("token");
    }
    const lookalikes = [
      "https://evil.example",
      `${WEB}.evil.example`,
      "http://localhost.evil.example",
      `${CUSTOM}.evil.example`,
      "http://quantchat.quantrinity.in",
      "https://quantchat.quantrinity.in:8443",
      "https://evilquantchat.quantrinity.in",
      "https://quantchat.quantrinity.in.evil.example",
    ];
    for (const origin of lookalikes) {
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
    expect(await get(CUSTOM, user.token)).toBe(CUSTOM);
    expect(await get("https://evil.example", user.token)).toBeNull();
  });

  it("allows any origin on files, whether or not the request names one", async () => {
    const user = await signup("files");
    const { data } = await call("GET", "system/anyTenant/ossToken?scene=chat&fileName=a.png", { token: user.token });
    await SELF.fetch(data.uploadUrl, { method: "PUT", headers: { "content-type": "image/png", "content-length": "4" }, body: "abcd" });
    for (const headers of [{}, { origin: WEB }] as Record<string, string>[]) {
      const reply = await SELF.fetch(data.downloadUrl, { headers });
      await reply.arrayBuffer();
      expect(reply.headers.get("access-control-allow-origin")).toBe("*");
    }
  });

  it("does not disturb the WebSocket upgrade", async () => {
    const socket = await connect(await signup("websocket"));
    await socket.close();
  });
});
