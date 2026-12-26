/**
 * A browser has no file system. Only the app's temporary upload files are kept, in memory. Other writes fail,
 * so callers such as the thumbnail cache keep using the remote URL instead of a local path that cannot load.
 */
export enum BaseDirectory {
  Audio = 1,
  Cache,
  Config,
  Data,
  LocalData,
  Document,
  Download,
  Picture,
  Public,
  Video,
  Resource,
  Temp,
  AppConfig,
  AppData,
  AppLocalData,
  AppCache,
  AppLog,
  Desktop,
  Executable,
  Font,
  Home,
  Runtime,
  Template
}

const files = new Map<string, Blob>()

const isTemporary = (path: string) => path.startsWith('temp-')

const missing = async (path: string): Promise<never> => {
  throw new Error(`No local file in the web app: ${path}`)
}

export const tempFile = (path: string) => files.get(path)

export const exists = async (path: string, _options?: unknown) => files.has(path)
export const mkdir = async (_path: string, _options?: unknown) => {}

export const writeFile = async (path: string, data: Uint8Array | ReadableStream<Uint8Array>, _options?: unknown) => {
  if (!isTemporary(path)) return missing(path)
  files.set(path, await new Response(data as BodyInit).blob())
}

export const remove = async (path: string, _options?: unknown) => {
  files.delete(path)
}

export const readFile = async (path: string, _options?: unknown) => {
  const file = files.get(path)
  return file ? new Uint8Array(await file.arrayBuffer()) : missing(path)
}

export const stat = async (path: string, _options?: unknown) => {
  const file = files.get(path)
  return file ? { size: file.size, isFile: true, isDirectory: false } : missing(path)
}

export const copyFile = (from: string, _to: string, _options?: unknown) => missing(from)
export const create = (path: string, _options?: unknown) => missing(path)
export const readDir = async (_path: string, _options?: unknown) => [] as never[]
