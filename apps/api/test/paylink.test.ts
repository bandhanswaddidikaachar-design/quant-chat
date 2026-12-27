import { describe, expect, it } from "vitest";
import { befriend, call, signup } from "./helpers";

describe("payment link", () => {
  it("accepts https links on allowed hosts only", async () => {
    const alice = await signup("alice");
    const bob = await signup("bob");
    const roomId = await befriend(alice, bob);
    const send = (url: string) =>
      call("POST", "im/chat/msg", { token: alice.token, body: { id: `P${Math.random()}`, roomId, msgType: 19, body: { url, note: "lunch", amount: 5 } } });

    const sent = await send("https://RZP.io/l/abc");
    expect(sent.data.message.body).toEqual({ url: "https://rzp.io/l/abc", note: "lunch" });
    for (const url of [
      "http://rzp.io/l/abc",
      "https://rzp.io.evil.example/l",
      "https://rzp.io@evil.example/l",
      "https://user@rzp.io/l",
      "https://rzp.io:8443/l",
      "https://evil.example/?u=https://rzp.io",
      "upi://pay?pa=x@bank",
      "javascript:alert(1)",
      "not a url",
    ]) {
      expect((await send(url)).code, url).toBe(400);
    }
    expect((await call("GET", "im/chat/contact/list", { token: bob.token })).data[0].text).toBe("[Payment link]");
  });
});
