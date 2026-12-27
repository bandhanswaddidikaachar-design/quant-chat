import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_HOME,
  DEEP_LINK_KEY,
  isSafeInternalPath,
  rememberDeepLink,
  takeDeepLinkDestination
} from './DeepLinkRestore'

// The web build sets VITE_QC_WEB; vitest runs without it, so the restore is checked as a no-op here.
// isSafeInternalPath is pure, so it is tested directly. It is an allowlist: only the listed pages and a
// numeric channel detail path are accepted. Everything else is rejected by default.
describe('isSafeInternalPath', () => {
  it.each([
    '/mobile/my',
    '/mobile/channels',
    '/mobile/channels/12',
    '/mobile/stories',
    '/mobile/my?tab=1',
    '/mobile/channels/12#top',
    '/web/split/chatRoom/room/1000000001'
  ])('accepts %s', (path) => expect(isSafeInternalPath(path)).toBe(true))

  it.each([
    ['external URL', 'https://evil.example/mobile/my'],
    ['protocol-relative', '//evil.example/mobile/my'],
    ['outside the app', '/admin/settings'],
    ['backslash trick', '/mobile\\..\\admin'],
    ['encoded slash', '/mobile/%2f%2fevil.example'],
    ['double slash inside', '/mobile//my'],
    ['control character', '/mobile/my\n'],
    ['tab character', '/mobile/my\t'],
    ['DEL character', '/mobile/my\u007f'],
    ['backslash', '/mobile/my\\x'],
    ['generic mobile page not on the list', '/mobile/Foo'],
    ['friends page (sensitive, not allowlisted)', '/mobile/friends'],
    ['chat room without an id', '/mobile/chatRoom/chatMain'],
    ['chat room with an id (not allowlisted)', '/mobile/chatRoom/chatMain/123'],
    ['settings page', '/mobile/mobileMy/settings'],
    ['channel with a non-numeric id', '/mobile/channels/abc'],
    ['channel with a deeper path', '/mobile/channels/12/posts'],
    ['channel with an empty id', '/mobile/channels/'],
    ['message list (context only)', '/mobile/message'],
    ['home (context only)', '/mobile/home'],
    ['login page', '/mobile/login'],
    ['splash page', '/mobile/splashscreen'],
    ['not a string', 42],
    ['null', null],
    ['empty', ''],
    ['split room with a non-numeric id', '/web/split/chatRoom/room/abc'],
    ['split room with a deeper path', '/web/split/chatRoom/room/12/x'],
    ['split message list (context only)', '/web/split/message']
  ])('rejects %s', (_label, path) => expect(isSafeInternalPath(path)).toBe(false))
})

describe('takeDeepLinkDestination', () => {
  const memory = () => {
    const data = new Map<string, string>()
    return {
      data,
      getItem: (key: string) => data.get(key) ?? null,
      removeItem: (key: string) => void data.delete(key),
      setItem: (key: string, value: string) => void data.set(key, value)
    }
  }

  afterEach(() => vi.unstubAllEnvs())

  it('falls back to the home page when nothing is stored', () => {
    vi.stubEnv('VITE_QC_WEB', 'true')
    expect(takeDeepLinkDestination(memory())).toBe(DEFAULT_HOME)
  })

  // Positive path: with the web flag on, a remembered page is returned once and then cleared.
  it('sets, returns and clears a safe page in the web build', () => {
    vi.stubEnv('VITE_QC_WEB', 'true')
    const storage = memory()
    rememberDeepLink('/mobile/channels/12', storage)
    expect(storage.data.get(DEEP_LINK_KEY)).toBe('/mobile/channels/12')
    expect(takeDeepLinkDestination(storage)).toBe('/mobile/channels/12')
    expect(storage.data.has(DEEP_LINK_KEY)).toBe(false)
    expect(takeDeepLinkDestination(storage)).toBe(DEFAULT_HOME)
  })

  it('clears a stale unsafe value and returns home', () => {
    vi.stubEnv('VITE_QC_WEB', 'true')
    const storage = memory()
    storage.setItem(DEEP_LINK_KEY, 'https://evil.example/mobile/my')
    expect(takeDeepLinkDestination(storage)).toBe(DEFAULT_HOME)
    expect(storage.data.has(DEEP_LINK_KEY)).toBe(false)
  })

  it('does not store an unsafe page on write', () => {
    vi.stubEnv('VITE_QC_WEB', 'true')
    const storage = memory()
    rememberDeepLink('//evil.example/mobile/my', storage)
    expect(storage.data.has(DEEP_LINK_KEY)).toBe(false)
  })

  it('native build: remembering is a no-op and taking returns home', () => {
    vi.stubEnv('VITE_QC_WEB', '')
    const storage = memory()
    rememberDeepLink('/mobile/my', storage)
    expect(storage.data.has(DEEP_LINK_KEY)).toBe(false)
    storage.setItem(DEEP_LINK_KEY, '/mobile/my')
    expect(takeDeepLinkDestination(storage)).toBe(DEFAULT_HOME)
  })

  it('a write that throws does not block navigation', () => {
    vi.stubEnv('VITE_QC_WEB', 'true')
    const failing = {
      setItem: () => {
        throw new Error('QuotaExceededError')
      }
    }
    expect(() => rememberDeepLink('/mobile/my', failing)).not.toThrow()
  })

  it('a read or clear that throws falls back to home', () => {
    vi.stubEnv('VITE_QC_WEB', 'true')
    const failing = {
      getItem: () => {
        throw new Error('SecurityError')
      },
      removeItem: () => {
        throw new Error('SecurityError')
      }
    }
    expect(takeDeepLinkDestination(failing)).toBe(DEFAULT_HOME)
  })
})
