/**
 * CORS for the web client. Auth is a header token, never a cookie, so this only decides which web pages
 * may read replies. Native apps and the WebSocket upgrade are unaffected.
 */
const ALLOWED = /^(https:\/\/quantchat-web\.quantrinity\.workers\.dev|https:\/\/quantchat\.quantrinity\.in|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/;

const allowedOrigin = (request: Request): string | null => {
  const origin = request.headers.get("origin");
  return origin && ALLOWED.test(origin) ? origin : null;
};

export function preflight(request: Request): Response {
  const origin = allowedOrigin(request);
  if (!origin) return new Response(null, { status: 403 });
  return new Response(null, {
    status: 204,
    headers: {
      "access-control-allow-origin": origin,
      "access-control-allow-methods": "GET, POST, PUT, DELETE",
      "access-control-allow-headers": "token, content-type, authorization, range",
      "access-control-max-age": "86400",
      vary: "origin",
    },
  });
}

const EXPOSED = "etag, content-range, content-length, content-disposition";

export function withCors(request: Request, response: Response): Response {
  // Files are capability URLs with no cookies, and browsers cache them. An <img> load sends no Origin, so the
  // header must not depend on it, or a later fetch() of the same cached URL is refused.
  if (/^\/+files\//.test(new URL(request.url).pathname)) {
    const file = new Response(response.body, response);
    file.headers.set("access-control-allow-origin", "*");
    file.headers.set("access-control-expose-headers", EXPOSED);
    return file;
  }
  const origin = allowedOrigin(request);
  // A WebSocket upgrade cannot be copied into a new Response.
  if (!origin || response.status === 101) return response;
  const copy = new Response(response.body, response);
  copy.headers.set("access-control-allow-origin", origin);
  copy.headers.set("access-control-expose-headers", EXPOSED);
  copy.headers.append("vary", "origin");
  return copy;
}
