/** Web stand-in for @tauri-apps/api/event: one window, so an in-page bus. */
export type Event<T> = { event: string; id: number; payload: T }
export type UnlistenFn = () => void
export type EventCallback<T> = (event: Event<T>) => void

const listeners = new Map<string, Set<EventCallback<any>>>()
let nextId = 0

export const listen = async <T = unknown>(name: string, handler: EventCallback<T>): Promise<UnlistenFn> => {
  const set = listeners.get(name) ?? new Set()
  listeners.set(name, set)
  const entry: EventCallback<T> = (event) => handler(event)
  set.add(entry)
  return () => {
    set.delete(entry)
  }
}

export const once = async <T = unknown>(name: string, handler: EventCallback<T>): Promise<UnlistenFn> => {
  const unlisten = await listen<T>(name, (event) => {
    unlisten()
    handler(event)
  })
  return unlisten
}

export const emit = async (name: string, payload?: unknown): Promise<void> => {
  const event = { event: name, id: ++nextId, payload }
  for (const handler of [...(listeners.get(name) ?? [])]) {
    try {
      handler(event)
    } catch (error) {
      console.error(`[web] listener for ${name} failed`, error)
    }
  }
}

export const emitTo = (_target: string, name: string, payload?: unknown) => emit(name, payload)
