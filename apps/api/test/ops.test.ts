import { describe, expect, it, vi } from "vitest";
import { logRequest, routeName } from "../src/log";
import { call, ORIGIN, signup } from "./helpers";

const request = (path: string) => new Request(`${ORIGIN}/${path}`, { method: "POST" });

describe("request log", () => {
  it("never includes secrets from the URL", () => {
    expect(routeName(request("upload/signed.grant"))).toBe("POST upload");
    expect(routeName(request("files/chat/1/abcdef.png"))).toBe("POST files");
    expect(routeName(request("im/chat/msg?Token=secret"))).toBe("POST im/chat/msg");
  });

  it("records errors, rate limits and admin actions, and nothing else", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const reply = (code: number) => Response.json({ success: code === 200, code, msg: "private words", data: null });
    await logRequest(request("im/chat/msg"), reply(200), 10);
    await logRequest(request("im/chat/msg"), reply(403), 10);
    expect(log).not.toHaveBeenCalled();
    await logRequest(request("im/chat/msg"), reply(429), 10);
    await logRequest(request("admin/user"), reply(200), 10);
    await logRequest(request("im/chat/msg"), reply(200), 2500);
    await logRequest(request("im/chat/msg"), reply(500), 10);
    expect(log.mock.calls.map((c) => JSON.parse(c[0] as string).event)).toEqual(["rate-limited", "admin", "slow"]);
    expect(JSON.parse(error.mock.calls[0][0] as string)).toEqual({ event: "error", route: "POST im/chat/msg", code: 500, ms: 10 });
    expect(JSON.stringify([...log.mock.calls, ...error.mock.calls])).not.toContain("private words");
    vi.restoreAllMocks();
  });
});

describe("report review", () => {
  it("pages through open reports", async () => {
    const user = await signup("reporter");
    const target = await signup("reported");
    const report = () =>
      call("POST", "im/report", { token: user.token, body: { targetType: "user", targetId: target.uid, reason: "spam" } });
    await report();
    await report();
    const list = async (after: number) =>
      (await call("POST", "admin/reports", { body: { after }, headers: { "x-admin-token": "test-admin-token" } })).data as any[];
    const all = await list(0);
    expect(all.length).toBeGreaterThanOrEqual(2);
    expect((await list(all[0].id)).map((r) => r.id)).toEqual(all.slice(1).map((r) => r.id));
  });
});
