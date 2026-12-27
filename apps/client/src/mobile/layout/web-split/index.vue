<template>
  <MobileLayout>
  <div class="web-split h-100vh w-full grid grid-cols-[minmax(300px,360px)_1fr] overflow-hidden">
    <aside class="web-split__list min-h-0 border-r border-gray-200/60">
      <MobileMessagePage />
    </aside>
    <section class="web-split__chat min-h-0">
      <RouterView v-slot="{ Component }">
        <component :is="Component" v-if="Component" :key="route.fullPath" />
        <div v-else class="h-full flex-center text-(14px [--text-color])">{{ t('web.split.choose') }}</div>
      </RouterView>
    </section>
  </div>
  </MobileLayout>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import MobileMessagePage from '#/views/message/index.vue'

const { t } = useI18n()
const route = useRoute()
</script>
