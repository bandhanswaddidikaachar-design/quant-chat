import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { ApiError } from "../src/http";
import { validatePaymentLink, validateBody } from "../src/messages";
import { befriend, call, signup } from "./helpers";

const LINK = "https://rzp.io/l/abc";
const REJECTED_URLS = [
  "http://rzp.io/l/abc",
  "https://rzp.io.evil.example/l",
  "https://rzp.io@evil.example/l",
  "https://user@rzp.io/l",
  "https://rzp.io:8443/l",
  "https://evil.example/?u=https://rzp.io",
  "upi://pay?pa=x@bank",
  "javascript:alert(1)",
  "not a url",
];

const codeOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    return error instanceof ApiError ? error.code : "other";
  }
  return "ok";
};

// Validation only: these tests call the validator directly, so they do not depend on admission.
describe("payment link validation", () => {
  it("normalises allowlisted https links", () => {
    expect(validatePaymentLink({ url: "https://RZP.io/l/abc", note: "lunch" })).toEqual({ url: LINK, note: "lunch" });
  });

  it("rejects links that are not https on an exact allowlisted host", () => {
    for (const url of REJECTED_URLS) {
      expect(codeOf(() => validatePaymentLink({ url, note: "" })), url).toBe(400);
    }
  });
});

// Admission: every new send of type 19 is refused, whatever the body says.
describe("payment link admission", () => {
  it("refuses type 19 on send, for allowlisted and rejected links alike", async () => {
    const alice = await signup("alice");
    const bob = await signup("bob");
    const roomId = await befriend(alice, bob);
    const send = (url: string) =>
      call("POST", "im/chat/msg", { token: alice.token, body: { id: `P${Math.random()}`, roomId, msgType: 19, body: { url, note: "lunch" } } });

    for (const url of [LINK, ...REJECTED_URLS]) {
      const reply = await send(url);
      expect(reply.code, url).toBe(400);
      expect(reply.msg, url).toBe("Unsupported message type");
    }
    expect(codeOf(() => validateBody(19, { url: LINK, note: "" }, "https://api.test"))).toBe(400);

    // Nothing was stored, so the chat preview shows no payment link.
    expect((await call("GET", "im/chat/contact/list", { token: bob.token })).data[0].text).toBe("");
  });

  it("keeps stored payment link rows readable and refuses to forward them", async () => {
    const alice = await signup("alice");
    const bob = await signup("bob");
    const roomId = await befriend(alice, bob);
    const carol = await signup("carol");
    const toCarol = await befriend(alice, carol);

    // A row written before this denial. Inserted directly because send can no longer create it.
    const { meta } = await env.DB.prepare(
      "INSERT INTO messages (room_id, sender_id, client_msg_id, type, body, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    )
      .bind(Number(roomId), Number(alice.uid), "STORED-19", 19, JSON.stringify({ url: LINK, note: "old" }), Date.now())
      .run();
    const storedId = meta.last_row_id;

    // Old history still renders its preview.
    expect((await call("GET", "im/chat/contact/list", { token: bob.token })).data[0].text).toBe("[Payment link]");

    // Forwarding copies stored bodies, so both modes must refuse it.
    const forward = (type: number) =>
      call("POST", "im/room/mergeMessage", {
        token: alice.token,
        body: { fromRoomId: roomId, type, roomIds: [toCarol], messageIds: [storedId] },
      });
    expect((await forward(1)).code).toBe(400);
    expect((await forward(2)).code).toBe(400);
    expect((await call("GET", "im/chat/contact/list", { token: carol.token })).data[0].text).toBe("");
  });
});
