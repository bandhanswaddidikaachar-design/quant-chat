<template>
  <MobileScaffold :show-footer="false">
    <template #header>
      <HeaderBar :isOfficial="false" :hidden-right="true" :room-name="t('qr.join.title')" />
    </template>

    <template #container>
      <div class="flex flex-col gap-16px p-20px">
        <n-card size="small">
          <n-flex align="center" :size="16">
            <n-avatar round :size="56" :src="AvatarUtils.getAvatarUrl(group.avatar)" />
            <div class="flex-1 min-w-0">
              <div class="text-16px font-bold truncate">{{ group.name }}</div>
              <div class="text-12px color-#909090">{{ t('qr.join.members', { count: group.memberNum }) }}</div>
            </div>
          </n-flex>
        </n-card>

        <n-alert v-if="errorText" type="warning">{{ errorText }}</n-alert>

        <n-button
          v-if="!done"
          type="primary"
          block
          :disabled="!group.roomId || group.isMember"
          :loading="joining"
          @click="join">
          {{ group.isMember ? t('qr.join.already_member') : t('qr.join.confirm') }}
        </n-button>
        <n-button v-else block @click="openGroup">{{ t('qr.join.open') }}</n-button>
        <n-button quaternary block @click="router.back()">{{ t('qr.cancel') }}</n-button>
      </div>
    </template>
  </MobileScaffold>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { useChatStore } from '@/stores/chat'
import { useGlobalStore } from '@/stores/global'
import { joinGroupByQr, resolveQr } from '@/services/qrApi'
import { AvatarUtils } from '@/utils/AvatarUtils'

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const chatStore = useChatStore()
const globalStore = useGlobalStore()

const code = String(route.params.code ?? '')
const group = reactive({ roomId: '', name: '', avatar: '', memberNum: 0, isMember: false })
const errorText = ref('')
const joining = ref(false)
const done = ref(false)

// Resolve again on open: the code may have expired or been revoked since the scan
onMounted(async () => {
  try {
    const resolved = await resolveQr(code)
    if (resolved.kind !== 'group') {
      errorText.value = t('qr.join.not_a_group')
      return
    }
    Object.assign(group, resolved)
  } catch {
    // imRequest already showed the server's message (expired, revoked or blocked)
    errorText.value = t('qr.join.unavailable')
  }
})

const join = async () => {
  joining.value = true
  try {
    const { roomId } = await joinGroupByQr(code)
    group.roomId = roomId
    group.isMember = true
    done.value = true
    await chatStore.getSessionList(true)
  } catch {
    errorText.value = t('qr.join.failed')
  } finally {
    joining.value = false
  }
}

const openGroup = () => {
  globalStore.updateCurrentSessionRoomId(group.roomId)
  router.replace('/mobile/chatRoom/chatMain')
}
</script>
