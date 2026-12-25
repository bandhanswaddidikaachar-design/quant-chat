/** One JSON line per request worth looking at. Never logs query strings, bodies, tokens or user text. */
import { replyCodes } from "./http";

const SLOW_MS = 2000;

/** Method and path with the parts that are secrets or ids replaced. */
export function routeName(request: Request): string {
  const [first = "", ...rest] = new URL(request.url).pathname.split("/").filter(Boolean);
  // Upload links carry a signed grant and file URLs are capabilities: never log them.
  const path = first === "upload" || first === "files" ? first : [first, ...rest].join("/").slice(0, 60);
  return `${request.method} ${path}`;
}

/** Error type and where it happened. Messages can quote data, so only D1 errors (SQL and column names) keep theirs. */
export function describeError(error: unknown): { name: string; message?: string; at: string[] } {
  const { name = typeof error, message = "", stack = "" } = (error ?? {}) as Partial<Error>;
  const at = stack.split("\n").map((line) => line.trim()).filter((line) => line.startsWith("at ")).slice(0, 8);
  return message.startsWith("D1_") ? { name, message, at } : { name, at };
}

export function logRequest(request: Request, response: Response, ms: number): void {
  if (response.status === 101) return;
  // Errors keep HTTP 200 and put the code in the envelope, because HuLa reads it from there.
  const code = replyCodes.get(response) ?? response.status;
  const admin = new URL(request.url).pathname.startsWith("/admin/");
  const event = code >= 500 ? "error" : code === 429 ? "rate-limited" : admin ? "admin" : ms >= SLOW_MS ? "slow" : null;
  if (!event) return;
  const line = JSON.stringify({ event, route: routeName(request), code, ms });
  if (event === "error") console.error(line);
  else console.log(line);
}
