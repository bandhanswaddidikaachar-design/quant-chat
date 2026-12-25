<template>
  <div class="flex w-full flex-col h-full">
    <HeaderBar
      :isOfficial="false"
      :hidden-right="true"
      :enable-default-background="false"
      :enable-shadow="false"
      :room-name="t('ui-mobile.startGroupChat.title')" />

    <!-- 顶部搜索框 -->
    <div class="px-16px mt-10px flex gap-3">
      <div class="flex-1 py-5px shrink-0">
        <n-input
          v-model:value="keyword"
          :placeholder="t('ui-mobile.startGroupChat.searchPlaceholder')"
          clearable
          round
          spellCheck="false"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off">
          <template #prefix>
            <svg class="w-12px h-12px"><use href="#search"></use></svg>
          </template>
        </n-input>
      </div>
      <div class="flex justify-end items-center">
        <n-button strong secondary round @click="doSearch">{{ t('ui-mobile.startGroupChat.search') }}</n-button>
      </div>
    </div>

    <!-- 联系人列表 -->
    <!-- 联系人列表 -->
    <div ref="scrollArea" class="flex-1 overflow-y-auto px-16px mt-10px" :style="{ height: scrollHeight + 'px' }">
      <n-scrollbar style="max-height: calc(100vh - 150px)">
        <n-checkbox-group v-model:value="selectedList" class="flex flex-col gap-2">
          <div
            v-for="item in filteredContacts"
            :key="item.uid"
            class="rounded-10px border border-gray-200 overflow-hidden">
            <n-checkbox
              :value="item.uid"
              size="large"
              class="w-full flex items-center px-5px"
              :class="[
                'cursor-pointer select-none transition-colors duration-150',
                selectedList.includes(item.uid)
                  ? 'bg-[#f5f5f5] dark:bg-[#404040] border-blue-300'
                  : 'hover:bg-[#f5f5f5] dark:hover:bg-[#404040] border-gray-200'
              ]">
              <template #default>
                <!-- ✅ 强制一行展示 -->
                <div class="flex items-center gap-10px px-8px py-10px">
                  <!-- 头像 -->
                  <n-avatar
                    round
                    :size="44"
                    :src="AvatarUtils.getAvatarUrl(groupStore.getUserInfo(item.uid)!.avatar!)"
                    fallback-src="/logo.png"
                    style="border: 1px solid var(--avatar-border-color)" />
                  <!-- 文字信息 -->
                  <div class="flex flex-col leading-tight truncate">
                    <span class="text-14px font-medium truncate">
                      {{ groupStore.getUserInfo(item.uid)!.name }}
                    </span>
                    <div class="text-12px text-gray-500 flex items-center gap-4px truncate">
                      <template v-if="getUserState(item.uid)">
                        <img class="size-12px rounded-50%" :src="getUserState(item.uid)?.url" alt="" />
                        <n-text>{{ getUserState(item.uid)?.title }}</n-text>
                      </template>
                      <template v-else>
                        <n-badge :color="item.activeStatus === OnlineEnum.ONLINE ? '#1ab292' : '#909090'" dot />
                        <n-text>{{ item.activeStatus === OnlineEnum.ONLINE ? t('ui-mobile.startGroupChat.online') : t('ui-mobile.startGroupChat.offline') }}</n-text>
                      </template>
                    </div>
                  </div>
                </div>
              </template>
            </n-checkbox>
          </div>
        </n-checkbox-group>
      </n-scrollbar>
    </div>

    <!-- 底部操作栏 -->
    <div class="px-16px py-10px bg-white border-t border-gray-200 flex justify-between items-center">
      <span class="text-14px">{{ t('ui-mobile.startGroupChat.selected', { count: selectedList.length }) }}</span>
      <n-button color="#0f766e" :disabled="selectedList.length === 0" @click="createGroup">
        {{ t('ui-mobile.startGroupChat.create') }}
      </n-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
const { t } = useI18n()
import { storeToRefs } from 'pinia'
import { OnlineEnum, RoomTypeEnum } from '@/enums'
import router from '@/router'
import { useContactStore } from '@/stores/contacts'
import { useGroupStore } from '@/stores/group'
import { useUserStatusStore } from '@/stores/userStatus'
import { AvatarUtils } from '@/utils/AvatarUtils'
import * as ImRequestUtils from '@/utils/ImRequestUtils'
import { useChatStore } from '@/stores/chat.ts'
import { useGlobalStore } from '@/stores/global.ts'

const userStatusStore = useUserStatusStore()
const { stateList } = storeToRefs(userStatusStore)
const groupStore = useGroupStore()
const chatStore = useChatStore()
const globalStore = useGlobalStore()

/** 获取用户状态 */
const getUserState = (uid: string) => {
  const userInfo = groupStore.getUserInfo(uid)!
  const userStateId = userInfo.userStateId

  if (userStateId && userStateId !== '1') {
    return stateList.value.find((state: { id: string }) => state.id === userStateId)
  }
  return null
}

// store
const contactStore = useContactStore()

// 搜索关键字
const keyword = ref('')

// 选中的联系人 uid 数组
const selectedList = ref<string[]>([])

// 滚动高度计算
const scrollHeight = ref(600)
onMounted(() => {
  scrollHeight.value = window.innerHeight - 180
})

// 搜索逻辑
const doSearch = () => {
  // 这里只是触发响应式，实际过滤逻辑写在 computed 里
}

const filteredContacts = computed(() => {
  const contactsList = contactStore.contactsList.filter((c) => {
    if (c.uid === '1') {
      // 排除hula小管家
      return false
    }
    return true
  })

  if (!keyword.value) return contactsList
  return contactsList.filter((c) => {
    const name = groupStore.getUserInfo(c.uid)!.name
    if (name) {
      name.includes(keyword.value)
    } else {
      false
    }
  })
})

// 点击发起群聊
const createGroup = async () => {
  if (selectedList.value.length < 2) {
    window.$message.success(t('ui-mobile.startGroupChat.twoPersonLimit'))
    return
  }

  try {
    const result: any = await ImRequestUtils.createGroup({ uidList: selectedList.value })

    await chatStore.getSessionList(true)

    // A direct chat's detailId is a user id, which can equal the new room id, so match groups only
    const newRoomId = String(result?.roomId ?? result?.id)
    const findNewGroup = () =>
      chatStore.sessionList.find(
        (session) => session.type === RoomTypeEnum.GROUP && String(session.roomId) === newRoomId
      )
    // getSessionList can answer from the local cache, which does not have the new room yet
    if (!findNewGroup()) {
      await chatStore.addSession(newRoomId).catch((error) => console.warn('[group] load new session failed:', error))
    }
    const matchedSession = findNewGroup()

    if (matchedSession?.roomId) {
      globalStore.updateCurrentSessionRoomId(matchedSession.roomId)
      // the group exists by now, so a failed detail load must not report a failed creation
      await Promise.allSettled([
        groupStore.addGroupDetail(matchedSession.roomId),
        groupStore.getGroupUserList(matchedSession.roomId, true)
      ])
    }

    resetCreateGroupState()
    window.$message.success(t('ui-mobile.startGroupChat.created'))
    if (matchedSession?.roomId) await router.replace('/mobile/chatRoom/chatMain')
  } catch (error) {
    window.$message.error(t('ui-mobile.startGroupChat.createFailed'))
  }
}

const resetCreateGroupState = () => {
  selectedList.value = []
  keyword.value = ''
}
</script>

<style lang="scss" scoped></style>
