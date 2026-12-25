<template>
  <div v-if="showPopup" class="fixed inset-0 z-50 flex items-start justify-end">
    <!-- 背景遮罩 -->
    <div class="fixed inset-0 bg-black/20" @click="closePopup"></div>

    <!-- 弹窗内容 -->
    <div class="relative w-80 h-screen bg-white shadow-lg flex flex-col">
      <!-- 头部 -->
      <div class="flex items-center justify-between p-16px border-b border-#e5e5e5">
        <h3 class="text-16px font-600">{{ t('ui-components.feedNotification.title') }}</h3>
        <div class="flex items-center gap-8px">
          <n-button
            v-if="feednotificationStore.notificationStats.unreadCount > 0"
            text
            type="primary"
            size="small"
            @click="markAllAsRead">
            {{ t('ui-components.feedNotification.mark_all_read') }}
          </n-button>
          <n-button text type="error" size="small" @click="closePopup">{{ t('ui-components.feedNotification.close') }}</n-button>
        </div>
      </div>

      <!-- 通知列表 -->
      <div class="flex-1 overflow-y-auto">
        <div
          v-if="feednotificationStore.notifications.length === 0"
          class="flex items-center justify-center h-full text-#999">
          {{ t('ui-components.feedNotification.empty') }}
        </div>

        <div
          v-for="notification in feednotificationStore.notifications"
          :key="notification.id"
          class="border-b border-#f0f0f0 p-12px hover:bg-#f9f9f9 cursor-pointer transition-colors"
          @click="handleNotificationClick(notification)">
          <!-- 通知项 -->
          <div class="flex gap-12px">
            <!-- 头像 -->
            <n-avatar :size="40" round :src="AvatarUtils.getAvatarUrl(notification.operatorAvatar)" />

            <!-- 内容 -->
            <div class="flex-1 min-w-0">
              <div class="flex items-center justify-between mb-4px">
                <span class="text-13px font-500 text-#333">{{ notification.operatorName }}</span>
                <span v-if="!notification.isRead" class="w-8px h-8px rounded-full bg-#ff6b6b"></span>
              </div>

              <!-- 通知类型和内容 -->
              <div class="text-12px text-#666 mb-4px">
                <span v-if="notification.type === 'like'" class="text-#ff6b6b">👍 {{ t('ui-components.feedNotification.liked') }}</span>
                <span v-else class="text-#666">💬 {{ t('ui-components.feedNotification.commented') }}</span>
              </div>

              <!-- 朋友圈内容预览 -->
              <div class="text-12px text-#999 mb-4px line-clamp-2">{{ notification.feedContent }}</div>

              <!-- 评论内容（仅评论类型） -->
              <div
                v-if="notification.type === 'comment' && notification.commentContent"
                class="text-12px text-#666 bg-#f5f5f5 p-8px rounded mb-4px">
                {{ notification.commentContent }}
              </div>

              <!-- 时间 -->
              <div class="text-11px text-#ccc">{{ formatTime(notification.createTime) }}</div>
            </div>

            <!-- 删除按钮 -->
            <n-button text type="error" size="small" @click.stop="deleteNotification(notification.id)">{{ t('ui-components.feedNotification.delete') }}</n-button>
          </div>
        </div>
      </div>

      <!-- 底部操作 -->
      <div v-if="feednotificationStore.notifications.length > 0" class="border-t border-#e5e5e5 p-12px flex gap-8px">
        <n-button type="error" text block size="small" @click="clearAllNotifications">{{ t('ui-components.feedNotification.clear_all') }}</n-button>
      </div>
    </div>
  </div>

  <!-- 评论详情弹窗 -->
  <n-modal
    v-model:show="showCommentModal"
    preset="dialog"
    :title="t('ui-components.feedNotification.comment_detail')"
    :positive-text="t('ui-components.feedNotification.close')"
    :show-icon="false"
    @positive-click="showCommentModal = false">
    <div v-if="selectedNotification" class="space-y-16px">
      <!-- 朋友圈内容 -->
      <div class="p-12px bg-#f5f5f5 rounded-8px">
        <div class="text-12px text-#999 mb-4px">{{ t('ui-components.feedNotification.feed_content') }}</div>
        <div class="text-13px text-#666">{{ selectedNotification.feedContent }}</div>
      </div>

      <!-- 评论者信息 -->
      <div class="flex items-center gap-12px">
        <n-avatar :size="40" round :src="AvatarUtils.getAvatarUrl(selectedNotification.operatorAvatar)" />
        <div class="flex-1">
          <div class="text-13px font-500 text-#333">{{ selectedNotification.operatorName }}</div>
          <div class="text-12px text-#999">{{ formatTime(selectedNotification.createTime) }}</div>
        </div>
      </div>

      <!-- 评论内容 -->
      <div
        v-if="selectedNotification.type === 'comment'"
        class="p-12px bg-#f9f9f9 rounded-8px border-l-4 border-#0f766e">
        <div class="text-13px text-#666">{{ selectedNotification.commentContent }}</div>
      </div>

      <!-- 点赞提示 -->
      <div v-else class="p-12px bg-#fff3cd rounded-8px border-l-4 border-#ffc107">
        <div class="text-13px text-#666">👍 {{ t('ui-components.feedNotification.liked') }}</div>
      </div>
    </div>
  </n-modal>
</template>

<script setup lang="ts">
import { useFeedNotificationStore } from '@/stores/feedNotification'
import { AvatarUtils } from '@/utils/AvatarUtils'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const feednotificationStore = useFeedNotificationStore()
const showPopup = ref(false)
const showCommentModal = ref(false)
const selectedNotification = ref<any>(null)

// 监听通知列表变化
watch(
  () => feednotificationStore.notifications.length,
  (newLength) => {
    console.log('通知列表变化，当前通知数:', newLength)
  }
)

/**
 * 打开弹窗
 */
const openPopup = () => {
  console.log('🔔 打开通知弹窗，当前通知数:', feednotificationStore.notifications.length)
  console.log('🔔 通知列表:', feednotificationStore.notifications)
  showPopup.value = true
}

/**
 * 关闭弹窗
 */
const closePopup = () => {
  showPopup.value = false
}

/**
 * 处理通知点击
 */
const handleNotificationClick = (notification: any) => {
  feednotificationStore.markAsRead(notification.id)
  selectedNotification.value = notification
  showCommentModal.value = true
}

/**
 * 标记所有为已读
 */
const markAllAsRead = () => {
  feednotificationStore.markAllAsRead()
}

/**
 * 删除通知
 */
const deleteNotification = (notificationId: string) => {
  feednotificationStore.deleteNotification(notificationId)
}

/**
 * 清空所有通知
 */
const clearAllNotifications = () => {
  if (confirm(t('ui-components.feedNotification.clear_confirm'))) {
    feednotificationStore.clearAllNotifications()
  }
}

/**
 * 格式化时间
 */
const formatTime = (timestamp: number) => {
  const now = Date.now()
  const diff = now - timestamp
  const minutes = Math.floor(diff / 60000)
  const hours = Math.floor(diff / 3600000)
  const days = Math.floor(diff / 86400000)

  if (minutes < 1) return t('ui-components.feedNotification.just_now')
  if (minutes < 60) return t('ui-components.feedNotification.minutes_ago', { count: minutes })
  if (hours < 24) return t('ui-components.feedNotification.hours_ago', { count: hours })
  if (days < 7) return t('ui-components.feedNotification.days_ago', { count: days })

  const date = new Date(timestamp)
  return date.toLocaleDateString()
}

// 暴露方法给父组件
defineExpose({
  openPopup,
  closePopup
})
</script>

<style scoped lang="scss">
.line-clamp-2 {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
</style>
