/** Web stand-in for @tauri-apps/api/app. */
import packageJson from '../../../../package.json'

export const getVersion = async () => packageJson.version

export const setTheme = async (_theme?: string | null) => {}
