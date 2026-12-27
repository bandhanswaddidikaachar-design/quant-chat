/** Message body validation and the wire shape HuLa's Rust layer parses. */
import { bad, id, idList, str, type Input } from "./http";

export const TYPE = { text: 1, recalled: 2, image: 3, file: 4, voice: 5, video: 6, emoji: 7, location: 18, payLink: 19 } as const;

export interface MessageRow {
  id: number;
  room_id: number;
  sender_id: number;
  type: number;
  body: string;
  recalled_by: number | null;
  created_at: number;
  sender_name: string;
}

export const MESSAGE_SELECT = `SELECT m.id, m.room_id, m.sender_id, m.type, m.body, m.recalled_by, m.created_at, u.name AS sender_name
  FROM messages m JOIN users u ON u.id = m.sender_id`;

export type Marks = Record<string, { count: number; userMarked: boolean }>;

/** Reaction counts per message, as seen by one viewer. */
export async function marksFor(db: D1Database, msgIds: number[], viewerUid: number): Promise<Map<number, Marks>> {
  const { results } = await db
    .prepare(
      `SELECT msg_id, type, COUNT(*) AS n, MAX(user_id = ?1) AS mine FROM marks
       WHERE msg_id IN (SELECT value FROM json_each(?2)) GROUP BY msg_id, type`,
    )
    .bind(viewerUid, JSON.stringify(msgIds))
    .all<{ msg_id: number; type: number; n: number; mine: number }>();
  const all = new Map<number, Marks>();
  for (const r of results) {
    const marks = all.get(r.msg_id) ?? {};
    marks[String(r.type)] = { count: r.n, userMarked: r.mine === 1 };
    all.set(r.msg_id, marks);
  }
  return all;
}

export function wire(row: MessageRow, viewerUid: number, marks: Marks = {}) {
  let type = row.type;
  // `any` keeps the type usable as a Durable Object RPC return value.
  let body: any = JSON.parse(row.body);
  if (row.recalled_by !== null) {
    type = TYPE.recalled;
    const recalled = row.recalled_by === viewerUid ? "You recalled a message" : "This message was recalled";
    body = { content: row.recalled_by === 0 ? "This message was removed by a moderator" : recalled };
  }
  return {
    fromUser: { uid: String(row.sender_id), nickname: row.sender_name },
    message: {
      id: String(row.id),
      roomId: String(row.room_id),
      type,
      body,
      messageMarks: marks,
      sendTime: row.created_at,
    },
  };
}

export function preview(type: number, body: string, recalled: boolean): string {
  if (recalled) return "[Recalled]";
  if (type === TYPE.text) return String((JSON.parse(body) as Input).content ?? "").slice(0, 80);
  const labels: Record<number, string> = {
    3: "[Image]",
    4: "[File]",
    5: "[Voice]",
    6: "[Video]",
    7: "[Sticker]",
    9: "[Chat history]",
    18: "[Location]",
    19: "[Payment link]",
  };
  return labels[type] ?? "[Message]";
}

/** Exact host names of payment pages. QuantChat only carries the link: it never sees or moves money. */
const PAYMENT_HOSTS = new Set(["razorpay.me", "rzp.io", "pages.razorpay.com", "buy.stripe.com", "paypal.me"]);

/** Validates a payment link body. Not reachable for new messages: see `admitType`. */
export function validatePaymentLink(raw: unknown): Input {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) bad("Invalid body");
  const input = raw as Input;
  return { url: paymentUrl(input.url), note: str(input.note, "note", 100) };
}

function paymentUrl(value: unknown): string {
  const raw = str(value, "url", 512, 1);
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return bad("Invalid url");
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port || !PAYMENT_HOSTS.has(url.hostname)) {
    return bad("Only https links from supported payment providers can be sent");
  }
  // The parsed form, so what people see is what opens.
  return url.href;
}

const num = (value: unknown, field: string, max: number): number => {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n) || n < 0 || n > max) bad(`Invalid ${field}`);
  return Math.round(n);
};

/**
 * Message types that no new send or forward may create. Rows already stored with these types still
 * render through `wire` and `preview`; only creation is refused.
 */
const DENIED_TYPES: ReadonlySet<number> = new Set([TYPE.payLink]);

/** Admission: refuses a type before any body is looked at. Separate from validation. */
export function admitType(type: number): void {
  if (DENIED_TYPES.has(type)) bad("Unsupported message type");
}

/**
 * Returns a clean body containing only the fields allowed for the type.
 * Media URLs must point at this server's own file store.
 */
export function validateBody(type: number, raw: unknown, origin: string): Input {
  admitType(type);
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) bad("Invalid body");
  const input = raw as Input;
  const fileUrl = (value: unknown): string => {
    const url = str(value, "url", 512, 1);
    if (!url.startsWith(`${origin}/files/`)) bad("Invalid url");
    return url;
  };
  const size = () => num(input.size, "size", 100 * 1024 * 1024);
  let body: Input;
  switch (type) {
    case TYPE.text:
      body = { content: str(input.content, "content", 1024, 1) };
      break;
    case TYPE.image:
      body = { url: fileUrl(input.url), width: num(input.width, "width", 100000), height: num(input.height, "height", 100000), size: size() };
      break;
    case TYPE.file:
      body = { url: fileUrl(input.url), fileName: str(input.fileName, "fileName", 255, 1), size: size() };
      break;
    case TYPE.voice:
      body = { url: fileUrl(input.url), second: num(input.second, "second", 3600), size: size() };
      break;
    case TYPE.video:
      body = {
        url: fileUrl(input.url),
        size: size(),
        thumbUrl: fileUrl(input.thumbUrl),
        thumbWidth: num(input.thumbWidth, "thumbWidth", 100000),
        thumbHeight: num(input.thumbHeight, "thumbHeight", 100000),
        thumbSize: num(input.thumbSize, "thumbSize", 100 * 1024 * 1024),
      };
      break;
    case TYPE.emoji:
      body = { url: fileUrl(input.url) };
      break;
    case TYPE.location:
      body = {
        latitude: str(input.latitude === undefined ? "" : String(input.latitude), "latitude", 32, 1),
        longitude: str(input.longitude === undefined ? "" : String(input.longitude), "longitude", 32, 1),
        address: str(input.address, "address", 255, 1),
        precision: str(input.precision === undefined ? "" : String(input.precision), "precision", 32),
        timestamp: String(num(input.timestamp, "timestamp", Number.MAX_SAFE_INTEGER)),
      };
      break;
    default:
      return bad("Unsupported message type");
  }
  if (input.atUidList !== undefined && input.atUidList !== null) {
    body.atUidList = idList(input.atUidList, "atUidList", 10).map(String);
  }
  if (input.replyMsgId !== undefined && input.replyMsgId !== null && input.replyMsgId !== "") {
    body.replyMsgId = String(id(input.replyMsgId, "replyMsgId"));
  }
  return body;
}
