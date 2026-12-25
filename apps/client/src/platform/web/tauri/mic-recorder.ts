/** Voice messages are not ported yet. */
export const startRecording = async (): Promise<never> => {
  throw new Error('Voice messages are not available in the web app yet')
}

export const stopRecording = startRecording
