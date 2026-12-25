export interface AudioCompressionConfig {
  sampleRate?: number
}

const decode = async (audioBuffer: ArrayBuffer) => {
  const context = new AudioContext()
  try {
    return await context.decodeAudioData(audioBuffer.slice(0))
  } finally {
    await context.close()
  }
}

/** Downmix to mono, resample and encode as 16-bit PCM WAV. */
export async function compressAudioToWav(audioBuffer: ArrayBuffer, config: AudioCompressionConfig = {}): Promise<Blob> {
  const sampleRate = config.sampleRate ?? 16000
  const decoded = await decode(audioBuffer)
  const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * sampleRate)), sampleRate)
  const source = offline.createBufferSource()
  source.buffer = decoded
  source.connect(offline.destination)
  source.start()
  const samples = (await offline.startRendering()).getChannelData(0)

  const view = new DataView(new ArrayBuffer(44 + samples.length * 2))
  const text = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i))
  }
  text(0, 'RIFF')
  view.setUint32(4, 36 + samples.length * 2, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  text(36, 'data')
  view.setUint32(40, samples.length * 2, true)
  samples.forEach((sample, i) => {
    const clamped = Math.max(-1, Math.min(1, sample))
    view.setInt16(44 + i * 2, clamped * (clamped < 0 ? 0x8000 : 0x7fff), true)
  })
  return new Blob([view.buffer], { type: 'audio/wav' })
}

export async function getAudioInfo(audioBuffer: ArrayBuffer) {
  const decoded = await decode(audioBuffer)
  return {
    duration: decoded.duration,
    sampleRate: decoded.sampleRate,
    channels: decoded.numberOfChannels,
    size: audioBuffer.byteLength
  }
}

export function calculateCompressionRatio(originalSize: number, compressedSize: number): number {
  return Math.round((1 - compressedSize / originalSize) * 100)
}
