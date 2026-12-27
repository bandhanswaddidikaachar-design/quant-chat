<template>
  <div class="h-full flex-center text-(14px [--text-color])">{{ ready ? t('web.split.choose') : '' }}</div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { i18nReady } from '@/services/i18n'

const { t } = useI18n()
// Show the label only after the locale is loaded, so a raw key is never painted.
const ready = ref(false)
onMounted(() => {
  void i18nReady.finally(() => {
    ready.value = true
  })
})
</script>
