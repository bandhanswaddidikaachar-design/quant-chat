/** HTTP client for the HuLa envelope; the browser counterpart of im_request_client.rs. */
import { clearSession, readSession, writeSession } from './session'

export const API_URL: string = import.meta.env.VITE_QC_API_URL

const LOGIN_AGAIN = 'Please log in again'
const NETWORK_ERROR = 'Network connection failed. Check your network and try again.'

export class ApiError extends Error {
  constructor(
    readonly code: number,
    message: string
  ) {
    super(message)
  }
}

type Envelope = { code?: number; msg?: string; data?: unknown }
type Options = { body?: unknown; params?: unknown }

const send = async (method: string, path: string, options: Options, token?: string): Promise<Envelope> => {
  const url = new URL(`${API_URL}/${path}`)
  for (const [key, value] of Object.entries((options.params ?? {}) as Record<string, unknown>)) {
    if (value === undefined || value === null) continue
    // The server reads one value per name and splits lists on commas.
    url.searchParams.set(key, Array.isArray(value) ? value.join(',') : String(value))
  }
  const headers: Record<string, string> = {}
  if (token) headers.token = token
  // The server ignores bodies on GET, and fetch refuses to send one.
  let body: string | undefined
  if (method !== 'GET') {
    headers['content-type'] = 'application/json'
    body = JSON.stringify(options.body ?? {})
  }
  try {
    const response = await fetch(url, { method, headers, body })
    return (await response.json()) as Envelope
  } catch {
    throw new ApiError(0, NETWORK_ERROR)
  }
}

/** The session is gone: drop local data and return to the login screen. */
export const signOutLocally = () => {
  if (!readSession()) return
  clearSession()
  // Imported late: these modules depend on this one.
  void (async () => {
    const [{ disconnect }, { forgetAccount }, { useSettingStore }, { default: router }] = await Promise.all([
      import('./socket'),
      import('./messages'),
      import('@/stores/setting'),
      import('@/router')
    ])
    disconnect()
    useSettingStore().closeAutoLogin()
    await forgetAccount()
    await router.replace('/mobile/login')
  })().catch((error) => console.error('[web] sign-out failed', error))
}

let refreshing: Promise<void> | null = null

/** Rotates the tokens once, also across tabs. `staleToken` is the one the server rejected. */
export const refreshTokens = (staleToken: string): Promise<void> => {
  const rotate = async () => {
    const session = readSession()
    if (!session) throw new ApiError(401, LOGIN_AGAIN)
    if (session.token !== staleToken) return
    const result = await send('POST', 'oauth/anyTenant/refresh', { body: { refreshToken: session.refreshToken } })
    // Only a rejected token ends the session. A server error must not delete the local history.
    if (result.code === 401) {
      signOutLocally()
      throw new ApiError(401, LOGIN_AGAIN)
    }
    if (result.code !== 200) throw new ApiError(result.code ?? 0, result.msg || NETWORK_ERROR)
    const data = result.data as { token: string; refreshToken: string }
    writeSession({ uid: session.uid, token: data.token, refreshToken: data.refreshToken })
  }
  const locked = async () => {
    if (navigator.locks) await navigator.locks.request('qc-web-refresh', rotate)
    else await rotate()
  }
  refreshing ??= locked().finally(() => {
    refreshing = null
  })
  return refreshing
}

export const request = async <T = unknown>(method: string, path: string, options: Options = {}): Promise<T> => {
  for (let attempt = 0; ; attempt++) {
    const token = readSession()?.token
    const result = await send(method, path, options, token)
    if (result.code === 200) return result.data as T
    if (result.code === 406 && token && attempt < 2) {
      await refreshTokens(token)
      continue
    }
    if (result.code === 401) {
      signOutLocally()
      throw new ApiError(401, LOGIN_AGAIN)
    }
    throw new ApiError(result.code ?? 0, result.msg || NETWORK_ERROR)
  }
}
