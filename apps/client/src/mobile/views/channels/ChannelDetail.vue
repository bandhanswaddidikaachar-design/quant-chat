<template>
  <MobileScaffold :show-footer="false">
    <template #header>
      <HeaderBar :isOfficial="false" border :hidden-right="true" :room-name="channel?.name ?? ''" />
    </template>

    <template #container>
      <div v-if="channel" class="flex flex-col gap-12px h-full overflow-auto p-16px">
        <div class="flex items-center gap-12px">
          <n-avatar round :size="56" :src="AvatarUtils.getAvatarUrl(channel.avatar)" />
          <div class="flex-1 min-w-0">
            <div class="flex items-center gap-6px">
              <span class="text-16px font-bold truncate">{{ channel.name }}</span>
              <n-tag v-if="channel.verified === true" size="small" type="success" :bordered="false">
                {{ t('channels.verified') }}
              </n-tag>
            </div>
            <div class="text-12px color-#909090">
              @{{ channel.handle }} · {{ t('channels.followers', { count: channel.followerCount }) }}
            </div>
          </div>
          <n-button v-if="!channel.isOwner" size="small" :loading="following" @click="toggleFollow">
            {{ channel.isFollowing ? t('channels.unfollow') : t('channels.follow') }}
          </n-button>
        </div>
        <p v-if="channel.about" class="text-13px whitespace-pre-wrap break-words">{{ channel.about }}</p>
        <div class="flex justify-end gap-16px">
          <n-button v-if="channel.isOwner" text size="tiny" type="error" @click="deleteChannel">
            {{ t('channels.delete_channel') }}
          </n-button>
          <n-button v-else text size="tiny" @click="report('channel', channelId)">{{ t('safety.report') }}</n-button>
        </div>

        <n-card v-if="channel.isOwner" size="small">
          <n-flex vertical :size="8">
            <n-input
              v-model:value="content"
              type="textarea"
              :maxlength="2000"
              :placeholder="t('channels.post_placeholder')" />
            <MomentMediaPicker v-model="media" v-model:uploading="uploading" />
            <n-button type="primary" :loading="publishing" :disabled="!canPublish" @click="publish">
              {{ t('channels.publish') }}
            </n-button>
          </n-flex>
        </n-card>

        <p v-if="posts.length === 0 && !loadingPosts" class="text-center text-13px color-#909090 py-24px">
          {{ t('channels.no_posts') }}
        </p>
        <n-card v-for="post in posts" :key="post.postId" size="small">
          <p v-if="post.content" class="whitespace-pre-wrap break-words">{{ post.content }}</p>
          <video
            v-if="post.mediaType === 2"
            :src="post.urls[0]"
            class="w-full rounded-8px mt-8px"
            controls
            playsinline
            preload="metadata" />
          <n-image-group v-else-if="post.urls.length">
            <div class="grid grid-cols-3 gap-4px mt-8px">
              <n-image v-for="url in post.urls" :key="url" :src="url" object-fit="cover" class="aspect-square" />
            </div>
          </n-image-group>
          <div class="flex justify-between items-center mt-8px text-12px color-#909090">
            <span>{{ new Date(post.createTime).toLocaleString() }}</span>
            <n-button v-if="channel.isOwner" text size="tiny" type="error" @click="deletePost(post.postId)">
              {{ t('channels.delete_post') }}
            </n-button>
            <n-button v-else text size="tiny" @click="report('channelPost', post.postId)">
              {{ t('safety.report') }}
            </n-button>
          </div>
        </n-card>

        <n-button v-if="!isLast" text :loading="loadingPosts" @click="loadPosts">
          {{ t('channels.load_more') }}
        </n-button>
      </div>
    </template>
  </MobileScaffold>
</template>

<script setup lang="ts">
import { showConfirmDialog } from 'vant'
import 'vant/lib/index.css'
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import MomentMediaPicker, { type MomentMedia } from '@/components/common/MomentMediaPicker.vue'
import { useSafety } from '@/hooks/useSafety'
import {
  type Channel,
  type ChannelPost,
  followChannel,
  getChannel,
  getChannelPosts,
  markChannelRead,
  publishChannelPost,
  removeChannel,
  removeChannelPost
} from '@/services/channelApi'
import { AvatarUtils } from '@/utils/AvatarUtils'

const { t } = useI18n()
const router = useRouter()
const channelId = String(useRoute().params.channelId)
const { report } = useSafety()

const channel = ref<Channel>()
const following = ref(false)
const posts = ref<ChannelPost[]>([])
const cursor = ref('')
const isLast = ref(true)
const loadingPosts = ref(true)

const content = ref('')
const media = ref<MomentMedia[]>([])
const uploading = ref(false)
const publishing = ref(false)
const canPublish = computed(() => !uploading.value && (content.value.trim().length > 0 || media.value.length > 0))

// request failures already show a toast from imRequest
const loadPosts = async () => {
  loadingPosts.value = true
  try {
    const page = await getChannelPosts(channelId, cursor.value)
    posts.value = cursor.value ? [...posts.value, ...page.list] : page.list
    cursor.value = page.cursor
    isLast.value = page.isLast
  } finally {
    loadingPosts.value = false
  }
}

const reload = async () => {
  cursor.value = ''
  await loadPosts()
}

const toggleFollow = async () => {
  if (!channel.value) return
  following.value = true
  try {
    await followChannel(channelId, !channel.value.isFollowing)
    channel.value = await getChannel(channelId)
  } finally {
    following.value = false
  }
}

const publish = async () => {
  publishing.value = true
  try {
    const urls = media.value.map((item) => item.url)
    const mediaType = urls.length === 0 ? 0 : media.value[0].video ? 2 : 1
    await publishChannelPost({ channelId, content: content.value.trim(), mediaType, urls })
    content.value = ''
    media.value = []
    await reload()
  } finally {
    publishing.value = false
  }
}

/** Resolves false when the dialog is cancelled */
const confirmed = (message: string) =>
  showConfirmDialog({ message }).then(
    () => true,
    () => false
  )

const deletePost = async (postId: string) => {
  if (!(await confirmed(t('channels.confirm_delete_post')))) return
  await removeChannelPost(postId)
  posts.value = posts.value.filter((post) => post.postId !== postId)
}

const deleteChannel = async () => {
  if (!(await confirmed(t('channels.confirm_delete_channel')))) return
  await removeChannel(channelId)
  await router.replace('/mobile/channels')
}

onMounted(async () => {
  channel.value = await getChannel(channelId)
  await loadPosts()
  if (channel.value.unreadCount > 0) await markChannelRead(channelId)
})
</script>
