/** A web page cannot register system-wide shortcuts. */
export const register = async (_shortcut: unknown, _handler?: unknown) => {}
export const unregister = async (_shortcut: unknown) => {}
export const isRegistered = async (_shortcut: string) => false
