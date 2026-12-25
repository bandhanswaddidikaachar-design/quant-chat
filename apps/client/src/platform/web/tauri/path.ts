/** Web stand-in for @tauri-apps/api/path. These paths are labels; nothing is read from them. */
export const appDataDir = async () => '/app-data'
export const appCacheDir = async () => '/app-cache'
export const resourceDir = async () => '/resources'

export const join = async (...parts: string[]) => parts.join('/').replace(/\/{2,}/g, '/')

export const dirname = async (path: string) => path.slice(0, path.lastIndexOf('/')) || '/'
