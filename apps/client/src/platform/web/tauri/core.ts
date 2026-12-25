/** Web stand-in for @tauri-apps/api/core. */
import { run } from '../data/commands'

export class Channel<T = unknown> {
  onmessage: (message: T) => void = () => {}
}

export const invoke = async <T = unknown>(command: string, args?: unknown): Promise<T> => {
  try {
    return (await run(command, args)) as T
  } catch (error) {
    // Rust commands reject with a string, and callers show it as is.
    throw error instanceof Error ? error.message : String(error)
  }
}

export const convertFileSrc = (path: string) => path
