<template>
  <MobileScaffold :show-footer="false">
    <template #header>
      <HeaderBar
        :isOfficial="false"
        :hidden-right="true"
        :enable-default-background="false"
        :enable-shadow="false"
        :room-name="t('mobile_personal_info_qr.title')" />
    </template>

    <template #container>
      <div class="flex flex-col overflow-auto h-full">
        <!-- 页面全部内容 -->
        <div class="flex flex-col flex-1 items-center p-15px z-2 my-15">
          <n-card class="flex flex-col rounded-15px py-10">
            <div class="flex flex-1 flex-col px-5 gap-10px">
              <div class="flex flex-wrap ps-3 gap-10px">
                <div class="flex h-auto">
                  <n-avatar round :size="60" :src="AvatarUtils.getAvatarUrl(userStore.userInfo?.avatar || '')" />
                </div>

                <div
                  class="flex flex-col text-#4e4e4e h-auto gap-8px overflow-hidden justify-center text-18px whitespace-normal break-words max-w-46">
                  <n-text class="font-bold">{{ userInfo?.name }}</n-text>
                  <n-text depth="3" class="text-16px">
                    {{ t('mobile_personal_info_qr.account') }}:{{ userInfo?.account }}
                  </n-text>
                </div>
              </div>

              <div v-if="loadError || expired" class="flex flex-col items-center gap-8px py-30px">
                <span class="text-14px">{{ expired ? t('mobile_personal_info_qr.expired') : t('mobile_personal_info_qr.load_failed') }}</span>
                <n-button size="small" @click="loadQr">{{ t('mobile_personal_info_qr.refresh') }}</n-button>
              </div>
              <div v-else class="flex w-auto justify-center">
                <n-qr-code
                  :size="250"
                  class="rounded-12px"
                  :value="qrCodeValue"
                  color="#14997E"
                  :bg-color="qrCodeBgColor"
                  :type="qrCodeType"
                  :icon-src="AvatarUtils.getAvatarUrl(userStore.userInfo?.avatar ?? '')"
                  :icon-size="60"
                  :icon-margin="2"
                  :error-correction-level="qrErrorCorrectionLevel" />
              </div>

              <div class="flex justify-center text-gray">{{ t('mobile_personal_info_qr.scan_to_add') }}</div>
            </div>
          </n-card>
        </div>
      </div>
    </template>
  </MobileScaffold>
</template>

<script setup lang="ts">
import { onMounted } from 'vue'
import { AvatarUtils } from '@/utils/AvatarUtils'
import { useUserStore } from '@/stores/user'
import { useI18n } from 'vue-i18n'
import { getMyQr } from '@/services/qrApi'

const { t } = useI18n()
const qrCodeBgColor = ref('#FFFFFF')
const qrCodeType = ref('canvas' as const)
const qrErrorCorrectionLevel = ref('H' as const)

const userStore = useUserStore()

const userInfo = computed(() => {
  return userStore.userInfo
})

/** The server issues the payload and its expiry; a code the user revokes stops working */
const loadError = ref(false)
const qrCodeValue = ref('')
const expireTime = ref<number | null>(null)
const expired = computed(() => expireTime.value !== null && Date.now() >= expireTime.value)

const loadQr = async () => {
  loadError.value = false
  try {
    const qr = await getMyQr()
    qrCodeValue.value = qr.payload
    expireTime.value = qr.expireTime
  } catch {
    // imRequest already showed the server message
    loadError.value = true
  }
}

onMounted(loadQr)
</script>

<style lang="scss" scoped></style>
