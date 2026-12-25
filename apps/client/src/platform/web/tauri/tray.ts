/** A browser has no tray. */
export class TrayIcon {
  static async getById(_id: string): Promise<TrayIcon | null> {
    return null
  }

  static async new(_options?: unknown): Promise<TrayIcon> {
    return new TrayIcon()
  }
}
