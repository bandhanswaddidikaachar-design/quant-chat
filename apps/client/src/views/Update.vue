<template>
  <n-flex data-tauri-drag-region vertical class="login-box size-full select-none !gap-0">
    <div data-tauri-drag-region>
      <n-progress
        data-tauri-drag-region
        size="12"
        :border-radius="0"
        :color="changeColor('#0f766e', { alpha: 0.6 })"
        :rail-color="changeColor('#0f766e', { alpha: 0.2 })"
        :percentage="percentage"
        :show-indicator="false" />

      <NCarousel
        autoplay
        direction="vertical"
        :interval="3000"
        :show-dots="false"
        class="w-[90%] text-sm line-height-30px h-[30px] px-2 overflow-hidden cursor-default">
        <NCarouselItem
          data-tauri-drag-region
          v-for="(it, i) in list"
          :key="i"
          class="whitespace-nowrap align-middle text-(12px ellipsis) max-w-full box-border color-#909090"
          :title="it">
          {{ it }}
        </NCarouselItem>
      </NCarousel>

      <p class="cursor-default color-#0f766e text-center text-sm mt-4" data-tauri-drag-region>
        {{ t('message.update_window.updating') }} {{ percentage }}%
      </p>
    </div>
  </n-flex>
</template>
<script setup lang="tsx">
import { relaunch } from '@tauri-apps/plugin-process'
import { check } from '@tauri-apps/plugin-updater'
import { NCarousel, NCarouselItem } from 'naive-ui'
import { changeColor } from 'seemly'
import { useI18n } from 'vue-i18n'

const list = ref<string[]>([])
const updating = ref(false)
const percentage = ref(0)
const total = ref(0)
const downloaded = ref(0)
const { t } = useI18n()

const extractCommitMessages = (releaseBody: string) => {
  const commitmessageRegex = /^\* (.+)/gm
  const matchs = releaseBody.matchAll(commitmessageRegex)
  return Array.from(matchs, (match) => match[1])
}

const setupCommitList = (body: string) => {
  list.value = extractCommitMessages(body)
}

const doUpdate = async () => {
  await check()
    .then(async (e) => {
      if (!e?.available) {
        return
      }

      setupCommitList(e.body ?? '')

      await e.downloadAndInstall((event) => {
        switch (event.event) {
          case 'Started':
            total.value = event.data.contentLength ? event.data.contentLength : 0
            break
          case 'Progress':
            downloaded.value += event.data.chunkLength
            percentage.value = parseFloat(((downloaded.value / total.value) * 100 + '').substring(0, 4))
            break
          case 'Finished':
            break
        }
      })
      try {
        await relaunch()
      } catch (e) {
        console.log(e)
      }
    })
    .catch((e) => {
      console.log(e)
    })
    .finally(() => {
      updating.value = false
    })
}

onMounted(async () => {
  await doUpdate()
})
</script>

<style scoped lang="scss">
@use '@/styles/scss/global/login-bg';
</style>
