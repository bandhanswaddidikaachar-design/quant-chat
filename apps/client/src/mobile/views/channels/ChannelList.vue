<template>
  <MobileScaffold :show-footer="false">
    <template #header>
      <HeaderBar :isOfficial="false" border :hidden-right="true" :room-name="t('channels.title')" />
    </template>

    <template #container>
      <div class="flex flex-col h-full min-h-0 p-16px gap-12px">
        <div class="flex gap-8px shrink-0">
          <n-input
            v-model:value="keyword"
            clearable
            :placeholder="t('channels.search_placeholder')"
            @keyup.enter="search"
            @clear="results = null" />
          <n-button :disabled="keyword.trim().length < 2" @click="search">{{ t('channels.search') }}</n-button>
        </div>

        <div class="flex-1 min-h-0 overflow-auto flex flex-col gap-12px" data-testid="channel-list">
          <n-spin v-if="loading" />
          <p v-else-if="shown.length === 0" class="text-center text-13px color-#909090 py-32px">
            {{ results ? t('channels.no_results') : t('channels.empty') }}
          </p>

          <div
            v-for="channel in shown"
            :key="channel.channelId"
            class="flex items-center gap-12px py-8px cursor-pointer"
            @click="openChannel(channel.channelId)">
            <n-avatar round :size="44" :src="AvatarUtils.getAvatarUrl(channel.avatar)" />
            <div class="flex-1 min-w-0">
              <div class="flex items-center gap-6px">
                <span class="text-15px truncate">{{ channel.name }}</span>
                <n-tag v-if="channel.verified === true" size="small" type="success" :bordered="false">
                  {{ t('channels.verified') }}
                </n-tag>
              </div>
              <div class="text-12px color-#909090 truncate">@{{ channel.handle }}</div>
            </div>
            <n-badge v-if="channel.unreadCount > 0" :value="channel.unreadCount" :max="99" />
          </div>
        </div>

        <div class="shrink-0 pb-[var(--safe-area-inset-bottom)]" data-testid="channel-create-footer">
          <n-button block secondary size="large" class="h-44px!" @click="showCreate = true">{{ t('channels.create') }}</n-button>
        </div>
      </div>

      <n-modal v-model:show="showCreate" preset="card" class="w-90%" :title="t('channels.create')">
        <n-flex vertical :size="12">
          <n-radio-group v-model:value="form.kind">
            <n-radio value="channel">{{ t('channels.kind_channel') }}</n-radio>
            <n-radio value="official">{{ t('channels.kind_official') }}</n-radio>
          </n-radio-group>
          <n-input v-model:value="form.name" :maxlength="32" :placeholder="t('channels.name')" />
          <n-input v-model:value="form.handle" :maxlength="32" :placeholder="t('channels.handle')" />
          <n-input v-model:value="form.about" type="textarea" :maxlength="200" :placeholder="t('channels.about')" />
          <n-button type="primary" :loading="creating" :disabled="!canCreate" @click="create">
            {{ t('channels.create') }}
          </n-button>
        </n-flex>
      </n-modal>
    </template>
  </MobileScaffold>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import {
  type Channel,
  type ChannelKind,
  createChannel,
  getFollowingChannels,
  searchChannels
} from '@/services/channelApi'
import { AvatarUtils } from '@/utils/AvatarUtils'

const { t } = useI18n()
const router = useRouter()

const following = ref<Channel[]>([])
/** null until a search has run */
const results = ref<Channel[] | null>(null)
const keyword = ref('')
const loading = ref(true)
const shown = computed(() => results.value ?? following.value)

const showCreate = ref(false)
const creating = ref(false)
const form = reactive({ kind: 'channel' as ChannelKind, handle: '', name: '', about: '' })
const canCreate = computed(() => /^[a-z0-9_]{3,32}$/.test(form.handle) && form.name.trim().length > 0)

const openChannel = (channelId: string) => router.push(`/mobile/channels/${channelId}`)

// request failures already show a toast from imRequest
const search = async () => {
  const key = keyword.value.trim()
  if (key.length < 2) return
  results.value = await searchChannels(key)
}

const create = async () => {
  creating.value = true
  try {
    const { channelId } = await createChannel({ ...form, name: form.name.trim() })
    showCreate.value = false
    await openChannel(channelId)
  } finally {
    creating.value = false
  }
}

onMounted(async () => {
  try {
    following.value = await getFollowingChannels()
  } finally {
    loading.value = false
  }
})
</script>
