/** A browser has no file system: nothing exists and writes are dropped, so callers use the remote URL. */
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

const missing = async (path: string): Promise<never> => {
  throw new Error(`No local file in the web app: ${path}`)
}

export const exists = async (_path: string, _options?: unknown) => false
export const mkdir = async (_path: string, _options?: unknown) => {}
export const writeFile = async (_path: string, _data: unknown, _options?: unknown) => {}
export const remove = async (_path: string, _options?: unknown) => {}
export const copyFile = async (_from: string, _to: string, _options?: unknown) => {}
export const readDir = async (_path: string, _options?: unknown) => [] as never[]
export const readFile = (path: string, _options?: unknown): Promise<Uint8Array<ArrayBuffer>> => missing(path)
export const stat = (path: string, _options?: unknown) => missing(path)
export const create = (path: string, _options?: unknown) => missing(path)
