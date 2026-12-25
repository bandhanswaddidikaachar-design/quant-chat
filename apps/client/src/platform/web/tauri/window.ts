/** Web stand-in for @tauri-apps/api/window. */
import { WebviewWindow } from './webviewWindow'

export { PhysicalPosition } from './dpi'
export { WebviewWindow as Window }

export type Theme = 'light' | 'dark'
export type Monitor = {
  name: string | null
  size: { width: number; height: number }
  position: { x: number; y: number }
  scaleFactor: number
}

export const UserAttentionType = { Critical: 1, Informational: 2 } as const

export const getCurrentWindow = () => WebviewWindow.getCurrent()

export const primaryMonitor = async (): Promise<Monitor> => ({
  name: null,
  size: { width: window.screen.width, height: window.screen.height },
  position: { x: 0, y: 0 },
  scaleFactor: window.devicePixelRatio
})

export const currentMonitor = primaryMonitor
