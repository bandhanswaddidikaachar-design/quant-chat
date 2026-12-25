/** Tokens and device id. A browser has no secure store, so the CSP is what keeps scripts out. */
const SESSION_KEY = 'qc-web-session' // also read by web-boot.js (vite.web.config.ts)
const DEVICE_KEY = 'qc-web-device'

export type Session = { uid: string; token: string; refreshToken: string }

export const readSession = (): Session | null => {
  try {
    const session = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null')
    return session?.uid && session.token ? session : null
  } catch {
    return null
  }
}

export const writeSession = (session: Session) => localStorage.setItem(SESSION_KEY, JSON.stringify(session))

export const clearSession = () => localStorage.removeItem(SESSION_KEY)

/** One id per browser profile. The server keeps one session and one socket per id. */
export const deviceId = () => {
  let id = localStorage.getItem(DEVICE_KEY)
  if (!id) {
    id = `web-${crypto.randomUUID()}`
    localStorage.setItem(DEVICE_KEY, id)
  }
  return id
}
