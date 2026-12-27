<template>
  <MobileScaffold :show-footer="false">
    <template #header>
      <HeaderBar :isOfficial="false" :hidden-right="true" :room-name="t('qr.enter.title')" />
    </template>

    <template #container>
      <div class="flex flex-col gap-16px p-20px">
        <p class="text-13px color-#909090">{{ t('qr.enter.hint') }}</p>
        <n-input
          v-model:value="code"
          type="textarea"
          :autosize="{ minRows: 3, maxRows: 6 }"
          :maxlength="2000"
          spellCheck="false"
          :placeholder="t('qr.enter.placeholder')" />
        <n-alert v-if="errorText" type="warning">{{ errorText }}</n-alert>
        <n-button type="primary" block :disabled="!code.trim()" :loading="checking" @click="check">
          {{ t('qr.enter.check') }}
        </n-button>
      </div>
    </template>
  </MobileScaffold>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { resolveQr } from '@/services/qrApi'
import { useGlobalStore } from '@/stores/global'

const { t } = useI18n()
const router = useRouter()
const globalStore = useGlobalStore()

const code = ref('')
const errorText = ref('')
const checking = ref(false)

/**
 * Typing or pasting a code only asks the server what it is. Nothing is added, joined or
 * requested until the person confirms on the next screen.
 */
const check = async () => {
  const value = code.value.trim()
  checking.value = true
  errorText.value = ''
  try {
    const resolved = await resolveQr(value)
    if (resolved.kind === 'group') {
      router.push({ name: 'mobileConfirmJoinGroupQr', params: { code: value } })
      return
    }
    globalStore.addFriendModalInfo.uid = resolved.uid
    router.push({ name: 'mobileConfirmAddFriend' })
  } catch {
    // imRequest already showed the server's message (expired, revoked, blocked or invalid)
    errorText.value = t('qr.enter.failed')
  } finally {
    checking.value = false
  }
}
</script>
