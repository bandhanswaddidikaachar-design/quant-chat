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
import { onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import MobileMessagePage from '#/views/message/index.vue'
import { useChatStore } from '@/stores/chat'
import { useGlobalStore } from '@/stores/global'

const { t } = useI18n()
const route = useRoute()
const chatStore = useChatStore()
const globalStore = useGlobalStore()

// Reload restore: the room id in the URL reopens that conversation, but only if it is one of the signed-in user's
// sessions. An unknown or unauthorized room id falls back to the empty right pane; nothing is persisted across users.
onMounted(async () => {
  const roomId = typeof route.params.roomId === 'string' ? route.params.roomId : ''
  if (!roomId) return
  await chatStore.getSessionList(true).catch(() => undefined)
  const owned = chatStore.sessionList.some((session) => session.roomId === roomId)
  if (owned) {
    globalStore.updateCurrentSessionRoomId(roomId)
  }
})
</script>
