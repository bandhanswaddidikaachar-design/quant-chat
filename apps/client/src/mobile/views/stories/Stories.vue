<template>
  <MobileScaffold :show-footer="false">
    <template #header>
      <HeaderBar :isOfficial="false" border :hidden-right="true" :room-name="t('stories.title')" />
    </template>

    <template #container>
      <div class="flex flex-col gap-12px h-full overflow-auto p-16px">
        <n-card size="small">
          <n-flex vertical :size="8">
            <n-input v-model:value="text" type="textarea" :maxlength="500" :placeholder="t('stories.placeholder')" />
            <n-flex justify="space-between">
              <n-button :loading="posting" @click="input?.click()">{{ t('stories.add_media') }}</n-button>
              <n-button type="primary" :loading="posting" :disabled="!text.trim()" @click="postText">
                {{ t('stories.post') }}
              </n-button>
            </n-flex>
          </n-flex>
          <input ref="input" type="file" accept="image/*,video/*" class="hidden" @change="postFile" />
        </n-card>

        <n-spin v-if="loading" />
        <p v-else-if="authors.length === 0" class="text-center text-13px color-#909090 py-32px">
          {{ t('stories.empty') }}
        </p>
        <div
          v-for="author in authors"
          :key="author.uid"
          class="flex items-center gap-12px py-6px cursor-pointer"
          @click="open(author)">
          <n-avatar
            round
            :size="48"
            :class="author.hasUnviewed ? 'outline outline-2 outline-#0f766e' : ''"
            :src="AvatarUtils.getAvatarUrl(author.userAvatar)" />
          <div class="flex-1 min-w-0">
            <div class="text-15px truncate">{{ author.userName }}</div>
            <div class="text-12px color-#909090">{{ new Date(latest(author).createTime).toLocaleString() }}</div>
          </div>
        </div>
      </div>

      <div v-if="current && story" class="fixed inset-0 z-1000 flex flex-col bg-black color-white p-16px">
        <div class="flex gap-4px">
          <span
            v-for="(item, i) in current.stories"
            :key="item.storyId"
            class="h-3px flex-1 rounded-2px"
            :class="i <= index ? 'bg-white' : 'bg-white/30'" />
        </div>
        <div class="flex justify-between items-center py-12px">
          <span>{{ current.userName }}</span>
          <n-button text class="color-white!" @click="close">{{ t('stories.close') }}</n-button>
        </div>
        <div class="flex-1 min-h-0 flex flex-col items-center justify-center gap-12px" @click="next">
          <video
            v-if="story.mediaType === 2"
            :key="story.storyId"
            :src="story.url"
            class="max-w-full max-h-full"
            controls
            autoplay
            playsinline
            @click.stop />
          <img v-else-if="story.mediaType === 1" :src="story.url" class="max-w-full max-h-full" alt="" />
          <p v-if="story.content" class="text-18px text-center whitespace-pre-wrap break-words">{{ story.content }}</p>
        </div>
        <div class="flex justify-between items-center pt-12px">
          <template v-if="isMine">
            <n-button text class="color-white!" @click="showViewers">
              {{ t('stories.views', { count: story.viewCount ?? 0 }) }}
            </n-button>
            <n-button text type="error" @click="remove">{{ t('stories.delete') }}</n-button>
          </template>
          <n-button v-else text class="color-white!" @click="report('story', story.storyId)">
            {{ t('safety.report') }}
          </n-button>
          <n-button text class="color-white!" @click="next">{{ t('stories.next') }}</n-button>
        </div>
        <div v-if="viewers" class="max-h-40% overflow-auto pt-8px">
          <p v-for="viewer in viewers" :key="viewer.uid" class="text-13px py-4px">{{ viewer.userName }}</p>
        </div>
      </div>
    </template>
  </MobileScaffold>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { UploadSceneEnum } from '@/enums'
import { useSafety } from '@/hooks/useSafety'
import { useUpload } from '@/hooks/useUpload'
import {
  createStory,
  getStoryFeed,
  getStoryViewers,
  markStoryViewed,
  removeStory,
  type StoryAuthor,
  type StoryViewer
} from '@/services/storyApi'
import { useUserStore } from '@/stores/user'
import { AvatarUtils } from '@/utils/AvatarUtils'

// Same limit as the API
const MAX_BYTES = 25 * 1024 * 1024

const { t } = useI18n()
const { report } = useSafety()
const { uploadFile } = useUpload()
const userStore = useUserStore()

const authors = ref<StoryAuthor[]>([])
const loading = ref(true)
const text = ref('')
const posting = ref(false)
const input = ref<HTMLInputElement>()

const current = ref<StoryAuthor>()
const index = ref(0)
const viewers = ref<StoryViewer[] | null>(null)
const story = computed(() => current.value?.stories[index.value])
const isMine = computed(() => current.value?.uid === userStore.userInfo?.uid)

const latest = (author: StoryAuthor) => author.stories[author.stories.length - 1]

// request failures already show a toast from imRequest
const load = async () => {
  try {
    authors.value = await getStoryFeed()
  } finally {
    loading.value = false
  }
}

const show = (at: number) => {
  index.value = at
  viewers.value = null
  const shown = story.value
  if (!shown || isMine.value || shown.viewed) return
  shown.viewed = true
  markStoryViewed(shown.storyId).catch((error) => console.warn('[stories] view not recorded', error))
}

const open = (author: StoryAuthor) => {
  current.value = author
  const unseen = author.stories.findIndex((item) => !item.viewed)
  show(Math.max(0, unseen))
}

const close = () => {
  if (current.value) current.value.hasUnviewed = current.value.stories.some((item) => !item.viewed)
  current.value = undefined
}

const next = () => {
  if (current.value && index.value + 1 < current.value.stories.length) show(index.value + 1)
  else close()
}

const showViewers = async () => {
  if (story.value) viewers.value = await getStoryViewers(story.value.storyId)
}

const remove = async () => {
  if (!story.value) return
  await removeStory(story.value.storyId)
  current.value = undefined
  await load()
}

const postText = async () => {
  posting.value = true
  try {
    await createStory({ mediaType: 0, content: text.value.trim() })
    text.value = ''
    await load()
  } finally {
    posting.value = false
  }
}

const postFile = async (event: Event) => {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  // lets the same file be picked again
  target.value = ''
  if (!file) return
  if (file.size > MAX_BYTES) {
    window.$message.warning(t('stories.too_large'))
    return
  }
  posting.value = true
  try {
    const result = (await uploadFile(file, { scene: UploadSceneEnum.STORY })) as { downloadUrl?: string } | undefined
    if (!result?.downloadUrl) {
      window.$message.error(t('stories.upload_failed'))
      return
    }
    const mediaType = file.type.startsWith('video/') ? 2 : 1
    await createStory({ mediaType, url: result.downloadUrl, content: text.value.trim() })
    text.value = ''
    await load()
  } finally {
    posting.value = false
  }
}

onMounted(load)
</script>
