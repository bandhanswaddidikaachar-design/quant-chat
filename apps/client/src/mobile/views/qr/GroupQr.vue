<template>
  <MobileScaffold :show-footer="false">
    <template #header>
      <HeaderBar :isOfficial="false" :hidden-right="true" :room-name="t('qr.group.title')" />
    </template>

    <template #container>
      <div class="flex flex-col items-center gap-16px p-20px">
        <n-alert v-if="errorText" type="warning">{{ errorText }}</n-alert>
        <div v-else-if="payload" class="flex flex-col items-center gap-12px">
          <n-qr-code :size="250" :value="payload" color="#0f766e" :error-correction-level="'H'" />
          <p class="text-13px color-#909090 text-center">{{ t('qr.group.hint', { time: expiresText }) }}</p>
        </div>
        <n-spin v-else />
        <n-button v-if="payload || errorText" secondary @click="load">{{ t('qr.group.refresh') }}</n-button>
      </div>
    </template>
  </MobileScaffold>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useGlobalStore } from '@/stores/global'
import { getGroupQr } from '@/services/qrApi'

const { t } = useI18n()
const globalStore = useGlobalStore()
const payload = ref('')
const expireTime = ref<number | null>(null)
const errorText = ref('')

const expiresText = computed(() => (expireTime.value ? new Date(expireTime.value).toLocaleString() : ''))

/** Only owners and admins can create a group code; the server refuses anyone else */
const load = async () => {
  errorText.value = ''
  try {
    const qr = await getGroupQr(String(globalStore.currentSessionRoomId))
    payload.value = qr.payload
    expireTime.value = qr.expireTime
  } catch {
    // imRequest already showed the server message
    payload.value = ''
    errorText.value = t('qr.group.unavailable')
  }
}

onMounted(load)
</script>
