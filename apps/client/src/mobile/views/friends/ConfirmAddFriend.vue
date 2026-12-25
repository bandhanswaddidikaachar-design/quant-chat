<template>
  <div class="flex flex-col overflow-auto h-full">
    <MobileScaffold :show-footer="false">
      <template #header>
        <HeaderBar
          :isOfficial="false"
          :hidden-right="true"
          :enable-default-background="false"
          :enable-shadow="false"
          :room-name="t('ui-mobile.confirmAddFriend.title')" />
      </template>

      <template #container>
        <div class="flex flex-col gap-1 overflow-auto h-full">
          <!-- 内容区域 -->
          <div class="w-full h-full box-border flex flex-col">
            <n-flex vertical justify="center" :size="20" class="p-[55px_20px] m-20px rounded-15px bg-white">
              <n-flex align="center" justify="center" :size="20">
                <n-avatar round size="large" :src="avatarSrc" />

                <n-flex vertical :size="10">
                  <p class="text-[--text-color]">{{ userInfo.name }}</p>
                  <p class="text-(12px [--text-color])">{{ t('ui-mobile.confirmAddFriend.account', { account: userInfo.account }) }}</p>
                </n-flex>
              </n-flex>

              <n-input
                v-model:value="requestMsg"
                :allow-input="(value: string) => !value.startsWith(' ') && !value.endsWith(' ')"
                :autosize="requestMsgAutosize"
                :maxlength="60"
                :count-graphemes="countGraphemes"
                show-count
                spellCheck="false"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                type="textarea"
                :placeholder="t('ui-mobile.confirmAddFriend.placeholder')" />

              <n-button class="mt-30px" color="#0f766e" :loading="sending" :disabled="sending" @click="addFriend">
                {{ t('ui-mobile.confirmAddFriend.submit') }}
              </n-button>
            </n-flex>
          </div>
        </div>
      </template>
    </MobileScaffold>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
const { t } = useI18n()
import { useCommon } from '@/hooks/useCommon.ts'
import { useGlobalStore } from '@/stores/global.ts'
import { useGroupStore } from '@/stores/group'
import { useUserStore } from '@/stores/user.ts'
import { AvatarUtils } from '@/utils/AvatarUtils'
import { sendAddFriendRequest } from '@/utils/ImRequestUtils'
import router from '@/router'
import { showToast } from 'vant'
import 'vant/lib/index.css'

const globalStore = useGlobalStore()
const userStore = useUserStore()
const groupStore = useGroupStore()
const { countGraphemes } = useCommon()
const requestMsgAutosize = { minRows: 3, maxRows: 3 }
// computed: in a new window the shared profile cache can arrive after setup
const userInfo = computed(
  () => groupStore.getUserInfo(globalStore.addFriendModalInfo.uid!) ?? { name: '', avatar: '', account: '' }
)
const avatarSrc = computed(() => AvatarUtils.getAvatarUrl(userInfo.value!.avatar as string))
const requestMsg = ref()

const sending = ref(false)

const addFriend = async () => {
  // stays disabled after success until the page leaves
  sending.value = true
  try {
    await sendAddFriendRequest({
      msg: requestMsg.value,
      targetUid: globalStore.addFriendModalInfo.uid as string
    })
  } catch (error) {
    sending.value = false
    throw error
  }
  showToast(t('ui-mobile.confirmAddFriend.sent'))
  setTimeout(() => {
    router.push('/mobile/message')
  }, 2000)
}

onMounted(async () => {
  console.log(userInfo.value)
  requestMsg.value = t('ui-mobile.confirmAddFriend.defaultRequest', { name: userStore.userInfo!.name })
})
</script>

<style scoped lang="scss"></style>
