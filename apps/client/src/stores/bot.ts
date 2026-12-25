import { defineStore } from 'pinia'
import { StoresEnum } from '@/enums'
import { useI18nGlobal } from '@/services/i18n'

type BotViewType = 'readme' | 'markdown' | 'web' | 'assistant'

export const useBotStore = defineStore(StoresEnum.BOT, () => {
  const viewType = ref<BotViewType>('readme')
  const readmeLang = ref<'zh' | 'en'>('zh')
  const markdownSource = ref('')
  const webUrl = ref('')
  const assistantText = ref('')

  const displayText = computed(() => {
    switch (viewType.value) {
      case 'readme':
        return readmeLang.value === 'zh' ? useI18nGlobal().t('botStore.readmeChinese') : 'README (English)'
      case 'markdown':
        if (!markdownSource.value) return useI18nGlobal().t('botStore.markdownDocument')
        return markdownSource.value.split('/').pop() || markdownSource.value
      case 'web':
        if (!webUrl.value) return useI18nGlobal().t('botStore.externalLink')
        return webUrl.value
      case 'assistant':
        return assistantText.value || useI18nGlobal().t('botStore.previewingModel')
      default:
        return ''
    }
  })

  const setReadme = (lang: 'zh' | 'en') => {
    viewType.value = 'readme'
    readmeLang.value = lang
    markdownSource.value = ''
    webUrl.value = ''
  }

  const setMarkdown = (source: string) => {
    const decoded = (() => {
      try {
        return decodeURIComponent(source)
      } catch {
        return source
      }
    })()
    viewType.value = 'markdown'
    markdownSource.value = decoded
    webUrl.value = ''
  }

  const setWeb = (url: string) => {
    viewType.value = 'web'
    webUrl.value = url
  }

  const setAssistant = (text?: string) => {
    viewType.value = 'assistant'
    assistantText.value = text && text.trim().length ? text : ''
    markdownSource.value = ''
    webUrl.value = ''
  }

  const reset = () => {
    setReadme('zh')
  }

  return {
    viewType,
    readmeLang,
    markdownSource,
    webUrl,
    displayText,
    setReadme,
    setMarkdown,
    setWeb,
    setAssistant,
    reset
  }
})
