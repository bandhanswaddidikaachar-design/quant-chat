<template>
  <div class="flex flex-wrap gap-8px">
    <div v-for="(item, index) in items" :key="item.url" class="relative size-72px rounded-8px overflow-hidden">
      <video v-if="item.video" :src="item.url" class="size-full object-cover" muted />
      <img v-else :src="item.url" class="size-full object-cover" alt="" />
      <n-button
        circle
        size="tiny"
        class="absolute top-2px right-2px"
        :aria-label="t('momentMedia.remove')"
        @click="items = items.filter((_, i) => i !== index)">
        ×
      </n-button>
    </div>

    <n-button v-if="canAdd" dashed class="size-72px!" :loading="uploading" @click="input?.click()">
      {{ t('momentMedia.add') }}
    </n-button>
    <input ref="input" type="file" accept="image/*,video/*" multiple class="hidden" @change="handlePick" />
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useUpload } from '@/hooks/useUpload'

export type MomentMedia = { url: string; video: boolean }

// Same limits as the API
const MAX_IMAGES = 9
const MAX_BYTES = 25 * 1024 * 1024

const items = defineModel<MomentMedia[]>({ required: true })
const uploading = defineModel<boolean>('uploading', { default: false })

const { t } = useI18n()
const { uploadFile } = useUpload()
const input = ref<HTMLInputElement>()

const canAdd = computed(() => !items.value.some((item) => item.video) && items.value.length < MAX_IMAGES)

/** A post holds up to nine photos or exactly one video */
const fits = (video: boolean) => canAdd.value && !(video && items.value.length > 0)

const handlePick = async (event: Event) => {
  const target = event.target as HTMLInputElement
  const files = Array.from(target.files ?? [])
  // lets the same file be picked again
  target.value = ''

  uploading.value = true
  try {
    for (const file of files) {
      const video = file.type.startsWith('video/')
      if (!fits(video)) {
        window.$message.warning(t('momentMedia.limit'))
        break
      }
      if (file.size > MAX_BYTES) {
        window.$message.warning(t('momentMedia.too_large'))
        continue
      }
      const result = (await uploadFile(file)) as { downloadUrl?: string } | undefined
      if (!result?.downloadUrl) {
        window.$message.error(t('momentMedia.failed'))
        break
      }
      items.value = [...items.value, { url: result.downloadUrl, video }]
    }
  } finally {
    uploading.value = false
  }
}
</script>
