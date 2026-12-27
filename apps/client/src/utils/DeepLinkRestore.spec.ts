import { describe, expect, it } from 'vitest'
import { DEFAULT_HOME, DEEP_LINK_KEY, isSafeInternalPath, takeDeepLinkDestination } from './DeepLinkRestore'

// The web build sets VITE_QC_WEB; vitest runs without it, so the restore is checked as a no-op here.
// isSafeInternalPath is pure, so it is tested directly.
describe('isSafeInternalPath', () => {
  it.each(['/mobile/channels/12', '/mobile/my', '/mobile/Foo', '/mobile/message?x=1', '/mobile/chatRoom/chatMain#top'])(
    'accepts %s',
    (path) => expect(isSafeInternalPath(path)).toBe(true)
  )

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
    ['login page', '/mobile/login'],
    ['splash page', '/mobile/splashscreen'],
    ['not a string', 42],
    ['null', null],
    ['empty', '']
  ])('rejects %s', (_label, path) => expect(isSafeInternalPath(path)).toBe(false))
})

describe('takeDeepLinkDestination', () => {
  const memory = () => {
    const data = new Map<string, string>()
    return {
      getItem: (key: string) => data.get(key) ?? null,
      removeItem: (key: string) => void data.delete(key),
      setItem: (key: string, value: string) => void data.set(key, value)
    }
  }

  it('falls back to the home page when nothing is stored', () => {
    expect(takeDeepLinkDestination(memory())).toBe(DEFAULT_HOME)
  })

  it('returns no restore target in native builds, which never set VITE_QC_WEB', () => {
    const storage = memory()
    storage.setItem(DEEP_LINK_KEY, '/mobile/my')
    expect(takeDeepLinkDestination(storage)).toBe(DEFAULT_HOME)
  })
})
