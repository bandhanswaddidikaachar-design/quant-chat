/** PUT to the one-time upload link; the counterpart of upload_command.rs. */

// The server shows a file inline only with a media type, and some callers pass a generic one.
const TYPES: Record<string, string> = {
  bmp: 'image/bmp',
  gif: 'image/gif',
  heic: 'image/heic',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  mov: 'video/quicktime',
  mp4: 'video/mp4',
  webm: 'video/webm',
  m4a: 'audio/mp4',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  wav: 'audio/wav'
}

export const upload = async (url: string, path: string, file: Blob, declared?: string) => {
  const extension = path.slice(path.lastIndexOf('.') + 1).toLowerCase()
  const generic = !declared || declared === 'application/octet-stream'
  const type = generic ? (TYPES[extension] ?? 'application/octet-stream') : declared
  const response = await fetch(url, { method: 'PUT', headers: { 'content-type': type }, body: file })
  if (!response.ok) throw new Error((await response.text()) || `Upload failed (${response.status})`)
}
