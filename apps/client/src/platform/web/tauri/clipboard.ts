/** Web stand-in for @tauri-apps/plugin-clipboard-manager (text only). */
export const readText = () => navigator.clipboard.readText()
export const writeText = (text: string) => navigator.clipboard.writeText(text)

export const readImage = async (): Promise<never> => {
  throw new Error('Copying images is not available in the web app yet')
}

export const writeImage = async (_image: unknown): Promise<never> => readImage()
