<template>
  <MobileLayout>
    <div class="h-full flex flex-col">
      <!-- 页面全部内容 -->
      <div class="flex flex-col flex-1">
        <RouterView v-slot="{ Component }">
          <div class="page-view">
            <component :is="Component" :key="route.fullPath" />
          </div>
        </RouterView>
      </div>
    </div>
  </MobileLayout>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
const { t } = useI18n()
import { useRoute } from 'vue-router'
import { MittEnum } from '@/enums'
import { useMitt } from '@/hooks/useMitt'
import router from '@/router'
import { useGlobalStore } from '@/stores/global'
import { useUserStore } from '@/stores/user'
import { scanQRCodeAPI } from '@/utils/ImRequestUtils'
import { resolveQr } from '@/services/qrApi'

interface ScanData {
  type: string // 必须有
  [key: string]: any // 允许有其他任意字段
}

const handleScanLogin = async (data: ScanData) => {
  if (!Object.hasOwn(data, 'qrId')) {
    window.$message.warning(t('ui-mobile.myLayout.qrIdMissing'))
    throw new Error('登录二维码不存在qrId:', data as any)
  }

  const { qrId } = data

  const result = await scanQRCodeAPI({ qrId: qrId })

  router.push({
    name: 'mobileConfirmQRLogin',
    params: {
      ip: result.ip,
      expireTime: result.expireTime,
      deviceType: result.deviceType,
      locPlace: result.locPlace || undefined,
      qrId
    }
  })
}

const globalStore = useGlobalStore()
const userStore = useUserStore()

/**
 * A scanned user or group code. The server decides what the code means: the payload's uid or
 * roomId is never trusted, and an expired, revoked or blocked code is refused with a message.
 */
const handleScanQrCode = async (code: string) => {
  const resolved = await resolveQr(code)
  if (resolved.kind === 'user') {
    if (resolved.uid === userStore.userInfo?.uid) {
      window.$message.warning(t('ui-mobile.myLayout.addSelf'), { duration: 4000 })
      return
    }
    globalStore.addFriendModalInfo.uid = resolved.uid
    router.push({ name: 'mobileConfirmAddFriend' })
    return
  }
  globalStore.addGroupModalInfo.account = resolved.roomId
  globalStore.addGroupModalInfo.name = resolved.name
  globalStore.addGroupModalInfo.avatar = resolved.avatar
  router.push({ name: 'mobileConfirmJoinGroupQr', params: { code } })
}

/**
 * 监听事件扫码
 */
useMitt.on(MittEnum.QR_SCAN_EVENT, async (data: ScanData) => {
  // HuLa's own friend and group codes arrive as parsed JSON with a server-issued `code`.
  // Only that code is sent to the server; the rest of the payload is never trusted.
  if (data.type === 'addFriend' || data.type === 'scanEnterGroup') {
    const code = typeof data.code === 'string' ? data.code : ''
    if (!code || code.length > 64) {
      window.$message.warning(t('ui-mobile.myLayout.invalidQr'))
      return
    }
    try {
      await handleScanQrCode(code)
    } catch (error) {
      console.log('扫码失败:', error)
    }
    return
  }

  if (data.type === 'login') {
    try {
      await handleScanLogin(data)
    } catch (error) {
      console.log('扫码尝试获取Token失败:', error)
    }
    return
  }

  window.$message.warning(t('ui-mobile.myLayout.invalidQr'))
})

const route = useRoute()
</script>
