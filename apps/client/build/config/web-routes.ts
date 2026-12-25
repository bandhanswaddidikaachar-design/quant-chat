/**
 * The web build reads the request table (name -> method, path) from the Rust HTTP client,
 * so the two clients cannot drift apart.
 */
export type RouteTable = Record<string, [method: string, path: string]>

export const parseRoutes = (rust: string): RouteTable => {
  const urls = new Map<string, [string, string]>()
  const arm = /ImUrl::(\w+)\s*=>\s*\{?\s*\(\s*http::Method::(\w+),\s*"([^"]+)",?\s*\)/g
  for (const [, variant, method, path] of rust.matchAll(arm)) urls.set(variant, [method, path])

  const table: RouteTable = {}
  for (const [, name, variant] of rust.matchAll(/"(\w+)"\s*=>\s*\{?\s*Ok\(ImUrl::(\w+)\)/g)) {
    const url = urls.get(variant)
    if (url) table[name] = url
  }
  for (const required of ['login', 'register', 'getUserInfoDetail']) {
    if (!table[required]) throw new Error(`web-routes: "${required}" not found in im_request_client.rs`)
  }
  return table
}
