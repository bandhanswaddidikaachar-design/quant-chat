/** Group send fan-out and reconnect under load. Runs in Miniflare only; never point it at production. */
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { sign } from "../src/crypto";
import { GROUP_MAX } from "../src/groups";
import { call, connect, sendText, type TestUser } from "./helpers";

const MESSAGES = 40;
const SENDERS = 8;

/** A full group, written straight into D1 so the test does not spend its time hashing passwords. */
async function seedGroup(size: number) {
  const now = Date.now();
  const room = await env.DB.prepare("INSERT INTO rooms (type, name, account, active_at) VALUES (1, 'load', 'load', ?) RETURNING id")
    .bind(now)
    .first<{ id: number }>();
  const series = `WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n WHERE x < ${size})`;
  await env.DB.batch([
    env.DB.prepare(
      `${series} INSERT INTO users (id, account, email, pass_hash, name, created_at, last_seen_at)
       SELECT x + 5000, 'load' || x, 'load' || x || '@test.example', '', 'load ' || x, ?, ? FROM n`,
    ).bind(now, now),
    env.DB.prepare(
      `${series} INSERT INTO sessions (id, user_id, client_id, refresh_hash, expires_at)
       SELECT x + 5000, x + 5000, 'load-device-' || x, 'h' || x, ? FROM n`,
    ).bind(now + 3600_000),
    env.DB.prepare(`${series} INSERT INTO members (room_id, user_id, joined_at) SELECT ?, x + 5000, ? FROM n`).bind(room!.id, now),
  ]);
  const users: TestUser[] = Array.from({ length: size }, (_, i) => {
    const uid = 5001 + i;
    return {
      uid: String(uid),
      email: "",
      refreshToken: "",
      ip: "",
      clientId: `load-device-${i + 1}`,
      token: sign({ uid, sid: uid, exp: now + 3600_000 }, env.TOKEN_SECRET),
    };
  });
  return { roomId: String(room!.id), users };
}

const percentile = (values: number[], p: number) => [...values].sort((a, b) => a - b)[Math.ceil((p / 100) * values.length) - 1];

async function until(done: () => boolean, ms: number) {
  const end = Date.now() + ms;
  while (!done() && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 20));
}

describe("load", () => {
  it(`delivers every message once, in one order, to a group of ${GROUP_MAX}`, async () => {
    const { roomId, users } = await seedGroup(GROUP_MAX);
    const sockets = await Promise.all(users.map((u) => connect(u)));
    const received = (i: number) => sockets[i].frames.filter((f) => f.type === "receiveMessage").map((f) => Number(f.data.message.id));

    const latencies: number[] = [];
    const sent: number[] = [];
    const started = Date.now();
    await Promise.all(
      users.slice(0, SENDERS).map(async (sender, s) => {
        for (let i = 0; i < MESSAGES / SENDERS; i++) {
          const t = Date.now();
          const reply = await sendText(sender, roomId, `m${s}-${i}`);
          expect(reply.code).toBe(200);
          latencies.push(Date.now() - t);
          sent.push(Number(reply.data.message.id));
        }
      }),
    );
    const elapsed = Date.now() - started;
    // A sender's own device does not get an echo.
    const expectedCount = (i: number) => MESSAGES - (i < SENDERS ? MESSAGES / SENDERS : 0);
    await until(() => users.every((_, i) => received(i).length >= expectedCount(i)), 30_000);

    const ordered = [...sent].sort((a, b) => a - b);
    for (let i = 0; i < users.length; i++) {
      const got = received(i);
      expect(got).toHaveLength(expectedCount(i));
      expect(got).toEqual([...got].sort((a, b) => a - b));
      expect(new Set(got).size).toBe(got.length);
      if (i >= SENDERS) expect(got).toEqual(ordered);
    }
    console.log(
      `load: ${MESSAGES} messages x ${GROUP_MAX} members in ${elapsed} ms; send p50 ${percentile(latencies, 50)} ms, p95 ${percentile(latencies, 95)} ms (Miniflare, not production)`,
    );

    // Everyone drops, one message is sent, everyone returns at once.
    for (let i = 0; i < users.length; i++) for (const id of received(i)) sockets[i].ack(String(id));
    await Promise.all(sockets.map((socket) => socket.close()));
    const missed = await sendText(users[0], roomId, "while everyone was away");
    const back = await Promise.all(users.slice(1).map((u) => connect(u)));
    await until(() => back.every((socket) => socket.frames.some((f) => f.data?.message?.id === missed.data.message.id)), 30_000);
    for (const socket of back) expect(socket.frames.some((f) => f.data?.message?.id === missed.data.message.id)).toBe(true);
    await Promise.all(back.map((socket) => socket.close()));

    const history = await call("POST", "im/chat/msg/list", { token: users[1].token, body: {} });
    expect(history.data).toHaveLength(MESSAGES + 1);
  }, 180_000);
});
