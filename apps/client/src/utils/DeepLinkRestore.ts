// Remembers the page a user opened before a sign-in redirect, so a reload of a deep link
// (for example /mobile/channels/12) returns there after login instead of the message list.
// Web build only. Native builds never read or write the key, so their behavior is unchanged.
//
// The web boot script (vite.web.config.ts) runs before the app and cannot import this module.
// It reads the same declarative rule, serialized at build time, so the two checks cannot drift.

export const DEEP_LINK_KEY = 'qc.deepLinkRestore'
export const DEFAULT_HOME = '/mobile/home'

// Declarative rule. Plain data, no code, so it can be serialized into the boot script.
export const DEEP_LINK_RULE = {
  prefix: '/mobile/',
  notRestorable: ['/mobile/login', '/mobile/splashscreen', '/mobile/MobileForgetPassword'],
  // Context-only pages with no identity of their own. Returning to them after a reload shows an
  // empty or wrong screen (no room id, no channel id), so the restore falls back to the message list.
  contextOnly: ['/mobile/chatRoom/chatMain', '/mobile/message', '/mobile/home'],
  // Control characters (U+0000 to U+001F, U+007F). The backslash is checked separately.
  controlPattern: '[\\u0000-\\u001f\\u007f]',
  encodedSeparatorPattern: '%(2f|5c)'
} as const

const controlRegex = new RegExp(DEEP_LINK_RULE.controlPattern)
const encodedRegex = new RegExp(DEEP_LINK_RULE.encodedSeparatorPattern, 'i')
const BACKSLASH = String.fromCharCode(92)

export const isDeepLinkRestoreEnabled = (): boolean => import.meta.env.VITE_QC_WEB === 'true'

export const isSafeInternalPath = (path: unknown): path is string => {
  if (typeof path !== 'string') return false
  if (!path.startsWith(DEEP_LINK_RULE.prefix)) return false
  if (path.includes('//') || path.includes(BACKSLASH)) return false
  if (controlRegex.test(path) || encodedRegex.test(path)) return false
  const pathOnly = path.split(/[?#]/)[0]
  if (DEEP_LINK_RULE.contextOnly.includes(pathOnly as never)) return false
  return !DEEP_LINK_RULE.notRestorable.includes(pathOnly as never)
}

// Storage can throw (quota, private mode, disabled). A failure here must never block navigation.
export const rememberDeepLink = (path: string, storage: Pick<Storage, 'setItem'> = sessionStorage): void => {
  if (!isDeepLinkRestoreEnabled() || !isSafeInternalPath(path)) return
  try {
    storage.setItem(DEEP_LINK_KEY, path)
  } catch {
    // Restore is best effort. The user lands on the home page instead.
  }
}

export const forgetDeepLink = (storage: Pick<Storage, 'removeItem'> = sessionStorage): void => {
  try {
    storage.removeItem(DEEP_LINK_KEY)
  } catch {
    // Nothing else to clear.
  }
}

// Returns the stored path once, then clears it. A missing, unsafe or unreadable value falls back to home.
export const takeDeepLinkDestination = (storage: Pick<Storage, 'getItem' | 'removeItem'> = sessionStorage): string => {
  if (!isDeepLinkRestoreEnabled()) return DEFAULT_HOME
  let stored: string | null = null
  try {
    stored = storage.getItem(DEEP_LINK_KEY)
  } catch {
    stored = null
  }
  forgetDeepLink(storage)
  return isSafeInternalPath(stored) ? stored : DEFAULT_HOME
}
