/** Web stand-in for @tauri-apps/plugin-http. */
export const fetch = (input: RequestInfo | URL, init?: RequestInit) => window.fetch(input, init)
