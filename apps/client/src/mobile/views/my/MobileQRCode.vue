<template>
  <div class="scanner-page">
    <HeaderBar
      class="scanner-header"
      :isOfficial="false"
      :hidden-right="true"
      :enable-default-background="false"
      :enable-shadow="false"
      room-name="" />

    <video ref="videoRef" class="preview" autoplay muted playsinline></video>

    <div class="scanner">
      <div
        class="w-60 h-60 mt-30% items-center justify-center border-op-50 overflow-hidden flex-col rounded-15px flex border-solid border-white border-3"></div>
    </div>
  </div>
</template>

<script setup lang="ts">
import jsQR from 'jsqr'
import { MittEnum } from '@/enums'
import { useMitt } from '@/hooks/useMitt'
import router from '@/router'

const videoRef = ref<HTMLVideoElement>()
const canvas = document.createElement('canvas')
let stream: MediaStream | null = null
let timer: ReturnType<typeof setTimeout> | undefined
let isActive = false

const stopScan = () => {
  isActive = false
  clearTimeout(timer)
  stream?.getTracks().forEach((track) => track.stop())
  stream = null
}

const handleResult = (content: string) => {
  stopScan()
  // Login codes need their parsed fields; QR codes for friends and groups go to the server as text
  let parsed: Record<string, unknown> | null = null
  try {
    parsed = JSON.parse(content)
  } catch {
    parsed = null
  }
  useMitt.emit(MittEnum.QR_SCAN_EVENT, { ...(parsed ?? {}), raw: content })
  if (window.history.length > 1) window.history.back()
  else window.close()
}

const scanFrame = () => {
  if (!isActive) return
  const video = videoRef.value
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (video && context && video.videoWidth) {
    // 缩小画面后再识别，降低低端机的计算量
    const scale = Math.min(1, 640 / video.videoWidth)
    canvas.width = Math.round(video.videoWidth * scale)
    canvas.height = Math.round(video.videoHeight * scale)
    context.drawImage(video, 0, 0, canvas.width, canvas.height)
    const image = context.getImageData(0, 0, canvas.width, canvas.height)
    const code = jsQR(image.data, image.width, image.height)
    if (code?.data) {
      handleResult(code.data)
      return
    }
  }
  timer = setTimeout(scanFrame, 200)
}

const startScan = async () => {
  try {
    const media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
    // 页面已离开时立即释放摄像头
    if (!isActive || !videoRef.value) {
      media.getTracks().forEach((track) => track.stop())
      return
    }
    stream = media
    videoRef.value.srcObject = media
    await videoRef.value.play()
    scanFrame()
  } catch (err) {
    console.error('扫码异常:', err)
    const name = (err as { name?: string })?.name
    alert(name === 'NotAllowedError' ? 'Camera permission denied. Enable it in system settings.' : 'An error occurred while scanning.')
    router.back()
  }
}

onMounted(() => {
  isActive = true
  startScan()
})

onUnmounted(stopScan)
</script>

<style scoped>
.scanner-page {
  position: relative;
  width: 100%;
  height: 100%;
}

.scanner-header {
  position: relative;
  z-index: 10; /* 确保头部在扫码层之上 */
}

.preview {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  background: #000;
}

.scanner {
  position: fixed;
  inset: 0;
  background: transparent;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 18px;
  text-align: center;
  pointer-events: none; /* 不拦截点击，避免遮挡返回按钮 */
}

.scanner > div {
  z-index: 1;
}
</style>
