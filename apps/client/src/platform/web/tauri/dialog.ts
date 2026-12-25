/** Web stand-in for @tauri-apps/plugin-dialog. File picking is not ported yet, so it reads as cancelled. */
export const open = async (_options?: unknown): Promise<null> => null
export const save = async (_options?: unknown): Promise<null> => null
export const confirm = async (message: string, _options?: unknown) => window.confirm(message)
export const ask = confirm
export const message = async (text: string, _options?: unknown) => window.alert(text)
