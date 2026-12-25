<template>
  <div>
    <div class="flex gap-2 mx-2">
      <n-input type="text" :placeholder="t('ui-mobile.searchChat.placeholder')" />
      <n-button strong secondary type="primary" @click="() => router.back()">{{ t('ui-mobile.searchChat.cancel') }}</n-button>
    </div>

    <div class="flex flex-col items-center mt-10">
      <div class="mb-8 text-gray">{{ t('ui-mobile.searchChat.hint') }}</div>
      <div class="grid grid-cols-3 gap-4 max-w-xs">
        <n-button text class="text-size-lg text-center" type="primary">{{ t('ui-mobile.searchChat.groupMembers') }}</n-button>
        <n-button text class="text-size-lg text-center" type="primary">{{ t('ui-mobile.searchChat.date') }}</n-button>
        <n-button
          text
          class="text-size-lg text-center"
          type="primary"
          @click="
            () =>
              router.push({
                name: 'mobileMediaViewer'
              })
          ">
          {{ t('ui-mobile.searchChat.imageAndVideo') }}
        </n-button>
        <n-button text class="text-size-lg text-center" type="primary">{{ t('ui-mobile.searchChat.file') }}</n-button>
        <n-button text class="text-size-lg text-center" type="primary">{{ t('ui-mobile.searchChat.link') }}</n-button>
        <n-button text class="text-size-lg text-center" type="primary">{{ t('ui-mobile.searchChat.music') }}</n-button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
const { t } = useI18n()
const router = useRouter()
</script>

<style scoped></style>
