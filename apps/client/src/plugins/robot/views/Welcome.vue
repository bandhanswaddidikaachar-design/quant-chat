<template>
  <n-flex data-tauri-drag-region vertical :size="10" align="center" justify="center" class="flex flex-1">
    <!-- logo -->
    <img data-tauri-drag-region class="w-275px h-125px drop-shadow-2xl" src="/brand.png" alt="" />

    <n-flex data-tauri-drag-region vertical justify="center" :size="16" class="p-[30px_20px]">
      <n-flex justify="space-between" align="center">
        <p class="text-(14px [--chat-text-color])">{{ t('logic-robot.welcome.intro') }}</p>
        <n-button
          type="primary"
          size="small"
          :disabled="!hasAvailableRoles"
          :loading="roleLoading"
          @click="handleCreateNewChat">
          <template #icon>
            <svg class="size-16px"><use href="#plus"></use></svg>
          </template>
          {{
            hasAvailableRoles
              ? t('logic-robot.welcome.new_chat')
              : t('logic-robot.welcome.create_role_first')
          }}
        </n-button>
      </n-flex>
      <n-scrollbar style="max-height: calc(100vh / var(--page-scale, 1) - 210px)">
        <n-flex style="padding: 6px" align="center" :size="[24, 16]">
          <n-flex
            vertical
            v-for="(item, index) in examplesList"
            :key="index"
            justify="center"
            :size="12"
            class="examples">
            <n-flex align="center" justify="space-between">
              <p class="text-(14px [--chat-text-color]) font-500">{{ item.title }}</p>
              <svg class="size-16px"><use :href="`#${item.icon}`"></use></svg>
            </n-flex>
            <component :is="item.content" />
          </n-flex>
        </n-flex>
      </n-scrollbar>
    </n-flex>
  </n-flex>
</template>
<script setup lang="tsx">
import { NFlex, NImage, NSkeleton } from 'naive-ui'
import type { VNode } from 'vue'
import { useI18n } from 'vue-i18n'
import { useMitt } from '@/hooks/useMitt.ts'
import { conversationCreateMy, chatRolePage } from '@/utils/ImRequestUtils'

type Example = {
  title: string
  icon: string
  content: VNode
}[]

const { t } = useI18n()

// 角色相关状态
const roleList = ref<any[]>([])
const roleLoading = ref(false)
const firstAvailableRole = computed(() => roleList.value[0] || null)
const hasAvailableRoles = computed(() => roleList.value.length > 0)

// 加载角色列表
const loadRoleList = async () => {
  roleLoading.value = true
  try {
    const data = await chatRolePage({ pageNo: 1, pageSize: 100 })
    // 只显示可用的角色（status === 0）
    roleList.value = (data.list || []).filter((item: any) => item.status === 0)
  } catch (error) {
    console.error('加载角色列表失败:', error)
    roleList.value = []
  } finally {
    roleLoading.value = false
  }
}

// 新增会话
const handleCreateNewChat = async () => {
  try {
    // 检查是否有可用角色
    if (!hasAvailableRoles.value) {
      window.$message.warning(t('logic-robot.welcome.create_role_first'))
      useMitt.emit('open-role-management')
      return
    }

    // 使用第一个可用角色的 ID
    const data = await conversationCreateMy({
      roleId: firstAvailableRole.value.id,
      knowledgeId: undefined,
      title: t('logic-robot.welcome.default_title')
    })

    if (data) {
      window.$message.success(t('logic-robot.welcome.create_success'))
      const newChat = {
        id: data.id || data,
        title: data.title || t('logic-robot.welcome.default_title'),
        createTime: data.createTime ?? Date.now(),
        messageCount: data.messageCount || 0,
        isPinned: data.pinned || false,
        roleId: firstAvailableRole.value.id,
        modelId: data.modelId
      }

      useMitt.emit('add-conversation', newChat)

      // 立即切换到新会话
      useMitt.emit('chat-active', newChat)

      // 触发返回聊天页面
      useMitt.emit('return-chat')
    }
  } catch (error) {
    console.error('创建会话失败:', error)
    window.$message.error(t('logic-robot.welcome.create_failed'))
  }
}

// 组件挂载时加载角色列表
onMounted(() => {
  loadRoleList()

  // 监听角色列表刷新事件
  useMitt.on('refresh-role-list', () => {
    console.log('Welcome 页面收到角色列表刷新事件')
    loadRoleList()
  })
})
const avatars = '/logo.png'
const examplesList: Example = [
  {
    title: t('logic-robot.welcome.ai_search'),
    icon: 'search',
    content: (
      <NFlex vertical size={12}>
        {Array.from({ length: 3 }, (_, index) => (
          <NFlex key={index} class={'search-item'}>
            <NImage width={50} height={45} previewDisabled class={'rounded-12px'} src={`${avatars}?${index}1`}>
              {{
                placeholder: () => (
                  <div class="w-50px h-45px rounded-12px bg-[--chat-hover-color]">
                    <NSkeleton height="100%" width="100%" class={'rounded-12px'} />
                  </div>
                )
              }}
            </NImage>
            <NFlex vertical justify="center" class={'text-(12px [--chat-text-color]) truncate flex-1'}>
              <p class="truncate w-full">{t('logic-robot.welcome.ai_search_msg1')}</p>
              <p>{t('logic-robot.welcome.ai_search_msg2')}</p>
            </NFlex>

            <svg
              style={{ filter: 'drop-shadow(0 0 0.6em #0f766e)' }}
              class="color-#0f766e p-[10px_4px] size-26px opacity-0 absolute top-1/2 right-24px transform -translate-x-1/2 -translate-y-1/2">
              <use href="#Up-GPT"></use>
            </svg>
          </NFlex>
        ))}
      </NFlex>
    )
  },
  {
    title: t('logic-robot.welcome.pdf_reading'),
    icon: 'notes',
    content: (
      <NFlex vertical size={12} class={'pdf-item'}>
        <NFlex vertical justify="center" class="content">
          <NFlex size={12} align={'center'}>
            <img class="size-24px" src="/file/pdf.svg" alt="" />
            <p class="text-(12px [--chat-text-color]) underline">{t('logic-robot.welcome.pdf_file_name')}</p>
          </NFlex>
          <p class="indent-8 text-(12px [--chat-text-color]) text-wrap leading-5">
            {t('logic-robot.welcome.pdf_paragraph')}
          </p>
          <ul class="list-disc list-inside indent-4 truncate text-(12px [--chat-text-color]) text-wrap leading-5">
            <li>{t('logic-robot.welcome.pdf_bullet')}</li>
          </ul>
        </NFlex>

        <NFlex vertical justify="center" align="center" class="foot">
          <svg
            style={{ filter: 'drop-shadow(0 0 0.6em #0f766e)' }}
            class="color-#0f766e p-[10px_4px] size-26px opacity-0">
            <use href="#Up-GPT"></use>
          </svg>
          <p class="text-(14px [--chat-text-color]) opacity-0">{t('logic-robot.welcome.pdf_read_more')}</p>
        </NFlex>
      </NFlex>
    )
  },
  {
    title: t('logic-robot.welcome.image_generation'),
    icon: 'photo',
    content: (
      <NFlex vertical justify="center" size={0} class={'photo-item'}>
        <NFlex align={'center'} size={10} class={'head'}>
          {Array.from({ length: 4 }, (_, index) => (
            <NImage width={128} height={90} previewDisabled class={'rounded-12px'} src={`${avatars}?${index}`}>
              {{
                placeholder: () => (
                  <div class="w-128px h-90px rounded-12px bg-[--chat-hover-color]">
                    <NSkeleton height="100%" width="100%" class={'rounded-12px'} />
                  </div>
                )
              }}
            </NImage>
          ))}
        </NFlex>

        <NFlex justify={'space-between'} align={'center'} class={'foot'}>
          <p class={'text-(14px [--chat-text-color]) font-500 pl-6px opacity-0'}>{t('logic-robot.welcome.try_it')}</p>
          <svg style={{ filter: 'drop-shadow(0 0 0.6em #0f766e)' }} class="color-#0f766e pr-6px size-26px opacity-0">
            <use href="#Up-GPT"></use>
          </svg>
        </NFlex>
      </NFlex>
    )
  }
]
</script>

<style lang="scss">
.examples {
  @apply w-300px h-fit rounded-12px p-10px box-border cursor-pointer border-(solid 1px [--line-color]) custom-shadow;
  &:hover {
    .search-item:not(:hover) {
      @apply blur-md scale-94;
    }
    @apply outline outline-2 outline-#0f766e outline-offset;
  }
}

.search-item {
  @apply relative rounded-12px p-6px box-border cursor-pointer transition-all duration-600 ease-in-out;
  svg {
    @apply transition-all duration-600 ease-in-out;
  }
  &:hover {
    @apply bg-[--chat-hover-color] scale-104;
    svg {
      @apply opacity-100 translate-x-20px;
    }
  }
}

.pdf-item {
  @apply relative;
  .content {
    @apply bg-[--chat-hover-color] h-195px rounded-12px p-10px box-border transition-all duration-600 ease-in-out;
  }
  .foot {
    @apply absolute top-2/3 left-1/2 transform -translate-x-1/2 -translate-y-1/2;
    svg,
    p {
      @apply transition-all duration-600 ease-in-out;
    }
  }
  &:hover .content {
    @apply blur-md;
  }
  &:hover .foot {
    svg,
    p {
      @apply opacity-100 translate-y--30px;
    }
  }
}

.photo-item {
  @apply relative p-6px box-border;
  .foot {
    @apply w-full h-40px absolute bottom--30px left-0 rounded-12px transition-all duration-600 ease-in-out;
  }
  &:hover {
    .head {
      @apply blur-md scale-94 transition-all duration-600 ease-in-out;
    }
    .foot {
      @apply backdrop-blur-xl bg-#F1F1F133 translate-y--30px;
      svg,
      p {
        @apply opacity-100;
      }
    }
  }
}
</style>
