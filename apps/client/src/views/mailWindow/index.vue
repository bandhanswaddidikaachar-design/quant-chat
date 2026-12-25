<template>
  <div class="size-full rounded-8px bg-[--right-bg-color]">
    <ActionBar :shrink="false" :current-label="WebviewWindow.getCurrent().label" />

    <n-alert :title="t('ui-views.mail.notice_title')" type="warning">{{ t('ui-views.mail.coming_soon') }}</n-alert>
  </div>
</template>
<script setup lang="ts">
import { getCurrentWebviewWindow, WebviewWindow } from '@tauri-apps/api/webviewWindow'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

onMounted(async () => {
  await getCurrentWebviewWindow().show()
})
</script>
