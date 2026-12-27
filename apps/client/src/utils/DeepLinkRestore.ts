// Remembers the page a user opened before a login redirect, so a reload of a deep link
// (for example /mobile/channels/12) returns there after login instead of the message list.
// Web build only. Native builds never read or write the key, so their behavior is unchanged.
// Only same-app paths are accepted. The value is checked on write and again on read, because
// sessionStorage is writable by any script on the origin.

export const DEEP_LINK_KEY = 'qc.deepLinkRestore'
export const DEFAULT_HOME = '/mobile/home'

const SAFE_PREFIX = '/mobile/'
// Pages that must never be a restore target: the auth and splash screens themselves.
const NOT_RESTORABLE = ['/mobile/login', '/mobile/splashscreen', '/mobile/MobileForgetPassword']

export const isDeepLinkRestoreEnabled = (): boolean => import.meta.env.VITE_QC_WEB === 'true'

export const isSafeInternalPath = (path: unknown): path is string => {
  if (typeof path !== 'string') return false
  if (!path.startsWith(SAFE_PREFIX)) return false
  // Reject backslashes, control characters and protocol-relative tricks.
  if (/[\u0000-\u001f\u007f\\]/.test(path)) return false
  if (path.includes('//')) return false
  // Reject encoded slashes or backslashes, which a browser may decode later.
  if (/%(2f|5c)/i.test(path)) return false
  const pathOnly = path.split(/[?#]/)[0]
  if (NOT_RESTORABLE.includes(pathOnly)) return false
  return true
}

export const rememberDeepLink = (path: string, storage: Pick<Storage, 'setItem'> = sessionStorage): void => {
  if (!isDeepLinkRestoreEnabled() || !isSafeInternalPath(path)) return
  storage.setItem(DEEP_LINK_KEY, path)
}

export const forgetDeepLink = (storage: Pick<Storage, 'removeItem'> = sessionStorage): void => {
  storage.removeItem(DEEP_LINK_KEY)
}

// Returns the stored path once, then clears it. Anything unsafe falls back to the home page.
export const takeDeepLinkDestination = (storage: Pick<Storage, 'getItem' | 'removeItem'> = sessionStorage): string => {
  if (!isDeepLinkRestoreEnabled()) return DEFAULT_HOME
  const stored = storage.getItem(DEEP_LINK_KEY)
  storage.removeItem(DEEP_LINK_KEY)
  return isSafeInternalPath(stored) ? stored : DEFAULT_HOME
}
