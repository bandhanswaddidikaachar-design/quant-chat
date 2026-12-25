/** Web stand-in for @tauri-apps/plugin-log. */
export const trace = async (message: string) => console.debug(message)
export const debug = async (message: string) => console.debug(message)
export const info = async (message: string) => console.info(message)
export const warn = async (message: string) => console.warn(message)
export const error = async (message: string) => console.error(message)
