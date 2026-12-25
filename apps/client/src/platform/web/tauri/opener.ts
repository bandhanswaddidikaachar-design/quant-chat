/** Web stand-in for plugin-opener and plugin-shell. Only web and mail links may open. */
export const openUrl = async (url: string) => {
  const target = new URL(url, window.location.href)
  if (!['http:', 'https:', 'mailto:'].includes(target.protocol)) throw new Error('Unsupported link')
  window.open(target.href, '_blank', 'noopener,noreferrer')
}

export const open = openUrl

export const openPath = async (path: string): Promise<never> => {
  throw new Error(`No local file in the web app: ${path}`)
}

export const revealItemInDir = openPath
