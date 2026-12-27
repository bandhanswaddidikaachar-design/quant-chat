<template>
  <MobileLayout>
  <div class="web-split h-100vh w-full grid grid-cols-[minmax(300px,360px)_1fr] overflow-hidden">
    <aside class="web-split__list min-h-0 border-r border-gray-200/60">
      <MobileMessagePage />
    </aside>
    <section class="web-split__chat min-h-0">
      <RouterView v-slot="{ Component }">
        <component :is="Component" v-if="Component && canShowRoute" :key="route.fullPath" />
        <div v-else class="h-full flex-center text-(14px [--text-color])">{{ t('web.split.choose') }}</div>
      </RouterView>
    </section>
  </div>
  </MobileLayout>
</template>

<script setup lang="ts">
import { computed, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import MobileMessagePage from '#/views/message/index.vue'
import { useChatStore } from '@/stores/chat'
import { useGlobalStore } from '@/stores/global'

const { t } = useI18n()
const route = useRoute()
const chatStore = useChatStore()
const globalStore = useGlobalStore()

// The room id in the URL. Empty on every route except the chat route.
const routeRoomId = computed(() => (route.name === 'webSplitChatMain' ? String(route.params.roomId ?? '') : ''))

// True when the room is in the signed-in user's own session list. The list loads asynchronously (login and reload),
// so this recomputes when the list fills in.
const ownsRouteRoom = computed(
  () => !!routeRoomId.value && chatStore.sessionList.some((session) => session.roomId === routeRoomId.value)
)

// Only a room the user owns renders in the right pane. Any other room id shows the placeholder, with no chat input.
const canShowRoute = computed(() => route.name !== 'webSplitChatMain' || ownsRouteRoom.value)

// A room from the URL that is not in the list yet: refresh the list. The store ignores a call while a load is
// running, and that load fills the list, so ownsRouteRoom picks the room up either way.
watch(
  routeRoomId,
  (roomId) => {
    if (roomId && !ownsRouteRoom.value) void chatStore.getSessionList(true).catch(() => undefined)
  },
  { immediate: true }
)

// Sets the open conversation once the room is confirmed as the user's. MobileChatMain reads this store value.
watch(
  () => (ownsRouteRoom.value ? routeRoomId.value : ''),
  (roomId) => {
    if (roomId) globalStore.updateCurrentSessionRoomId(roomId)
  },
  { immediate: true }
)
</script>
