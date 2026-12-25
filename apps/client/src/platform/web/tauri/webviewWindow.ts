/** Web stand-in for Tauri windows. The page is the phone app's single window. */
import { emit, type EventCallback, listen, once } from './event'

export const MAIN_LABEL = 'mobile-home'

export class WebviewWindow {
  // Window methods with no browser meaning are filled in by the proxy below.
  [method: string]: any

  readonly label: string

  constructor(label: string = MAIN_LABEL, _options?: unknown) {
    this.label = label
    return new Proxy(this, {
      get(target, property, receiver) {
        if (property in target || typeof property !== 'string') return Reflect.get(target, property, receiver)
        // Returning a function for `then` would turn the window into a thenable.
        if (property === 'then' || property.startsWith('__')) return undefined
        if (property.startsWith('on')) return async () => () => {}
        if (property.startsWith('is')) return async () => false
        return async () => undefined
      }
    })
  }

  static getCurrent(): WebviewWindow {
    return current
  }

  static async getByLabel(label: string): Promise<WebviewWindow | null> {
    return label === MAIN_LABEL ? current : null
  }

  static async getAll(): Promise<WebviewWindow[]> {
    return [current]
  }

  listen<T>(name: string, handler: EventCallback<T>) {
    return listen(name, handler)
  }

  once<T>(name: string, handler: EventCallback<T>) {
    return once(name, handler)
  }

  emit(name: string, payload?: unknown) {
    return emit(name, payload)
  }

  async isVisible() {
    return document.visibilityState === 'visible'
  }

  async isFocused() {
    return document.hasFocus()
  }

  async title() {
    return document.title
  }
}

const current = new WebviewWindow()

export const getCurrentWebviewWindow = () => current
export const getCurrentWebview = () => current
export const getAllWebviewWindows = () => WebviewWindow.getAll()
export { WebviewWindow as Webview }
