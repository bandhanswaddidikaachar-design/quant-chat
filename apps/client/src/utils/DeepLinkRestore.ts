// Remembers the page a user opened before a sign-in redirect, so a reload of a deep link
// (for example /mobile/channels/12) returns there after login instead of the message list.
// Web build only. Native builds never read or write the key, so their behavior is unchanged.
//
// The web boot script (vite.web.config.ts) runs before the app and cannot import this module.
// It reads the same declarative rule, serialized at build time, so the two checks cannot drift.

export const DEEP_LINK_KEY = 'qc.deepLinkRestore'
export const DEFAULT_HOME = '/mobile/home'

// Declarative rule. Plain data, no code, so it can be serialized into the boot script.
// An allowlist: only the exact pages below, plus a numeric channel detail path, can be restored.
// Anything else (friends, chat rooms, settings, login, unknown paths) falls back to the home page.
export const DEEP_LINK_RULE = {
  prefix: '/mobile/',
  exact: ['/mobile/my', '/mobile/channels', '/mobile/stories'],
  // A single numeric id, for example /mobile/channels/12. Nothing deeper and no other characters.
  channelDetailPattern: '^/mobile/channels/[0-9]+$',
  // Web split view chat: /web/split/chatRoom/room/<numeric room id>. The page shows it only for a room in the user's own session list.
  splitRoomPattern: '^/web/split/chatRoom/room/[0-9]+$',
  // Control characters (U+0000 to U+001F, U+007F). The backslash is checked separately.
  controlPattern: '[\\u0000-\\u001f\\u007f]',
  encodedSeparatorPattern: '%(2f|5c)'
} as const

const controlRegex = new RegExp(DEEP_LINK_RULE.controlPattern)
const encodedRegex = new RegExp(DEEP_LINK_RULE.encodedSeparatorPattern, 'i')
const channelDetailRegex = new RegExp(DEEP_LINK_RULE.channelDetailPattern)
const splitRoomRegex = new RegExp(DEEP_LINK_RULE.splitRoomPattern)
const BACKSLASH = String.fromCharCode(92)

export const isDeepLinkRestoreEnabled = (): boolean => import.meta.env.VITE_QC_WEB === 'true'

export const isSafeInternalPath = (path: unknown): path is string => {
  if (typeof path !== 'string') return false
  if (path.includes('//') || path.includes(BACKSLASH)) return false
  if (controlRegex.test(path) || encodedRegex.test(path)) return false
  // Query and hash are allowed by the rule, but the page must match the allowlist exactly.
  const pathOnly = path.split(/[?#]/)[0]
  if (DEEP_LINK_RULE.exact.includes(pathOnly as never)) return true
  return channelDetailRegex.test(pathOnly) || splitRoomRegex.test(pathOnly)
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
