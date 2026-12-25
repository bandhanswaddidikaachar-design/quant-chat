/** One JSON line per request worth looking at. Never logs query strings, bodies, tokens or user text. */
const SLOW_MS = 2000;

/** Method and path with the parts that are secrets or ids replaced. */
export function routeName(request: Request): string {
  const [first = "", ...rest] = new URL(request.url).pathname.split("/").filter(Boolean);
  // Upload links carry a signed grant and file URLs are capabilities: never log them.
  const path = first === "upload" || first === "files" ? first : [first, ...rest].join("/").slice(0, 60);
  return `${request.method} ${path}`;
}

export async function logRequest(request: Request, response: Response, ms: number): Promise<void> {
  if (response.status === 101) return;
  // Errors keep HTTP 200 and put the code in the envelope, because HuLa reads it from there.
  let code = response.status;
  if (response.headers.get("content-type")?.startsWith("application/json") && !new URL(request.url).pathname.startsWith("/files/")) {
    code = ((await response.clone().json()) as { code?: number }).code ?? code;
  }
  const admin = new URL(request.url).pathname.startsWith("/admin/");
  const event = code >= 500 ? "error" : code === 429 ? "rate-limited" : admin ? "admin" : ms >= SLOW_MS ? "slow" : null;
  if (!event) return;
  const line = JSON.stringify({ event, route: routeName(request), code, ms });
  if (event === "error") console.error(line);
  else console.log(line);
}
