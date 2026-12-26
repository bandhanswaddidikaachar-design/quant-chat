import { createDiscreteApi, darkTheme, lightTheme, NInput } from 'naive-ui'
import { computed, h, reactive, ref } from 'vue'
import { useI18nGlobal } from '@/services/i18n'
import { useSettingStore } from '@/stores/setting'
import * as ImRequestUtils from '@/utils/ImRequestUtils'

export type ReportTarget = 'user' | 'message' | 'group' | 'feed' | 'comment' | 'channel' | 'channelPost' | 'story'

/** People this account has blocked, shared by every profile view in this window */
const blocked = reactive(new Set<string>())

const t = (key: string) => useI18nGlobal().t(`safety.${key}`)

// A discrete dialog works from menus and popovers that unmount before the user answers
const createDialog = () => {
  const settingStore = useSettingStore()
  return createDiscreteApi(['dialog'], {
    configProviderProps: computed(() => ({
      theme: settingStore.themes.content === 'dark' ? darkTheme : lightTheme
    }))
  }).dialog
}

/** Resolves true on confirm and false on any way of dismissing the dialog */
const ask = (title: string, confirmText: string, content: () => ReturnType<typeof h>, valid = () => true) =>
  new Promise<boolean>((resolve) => {
    createDialog().warning({
      title,
      content,
      positiveText: confirmText,
      negativeText: t('cancel'),
      onPositiveClick: () => {
        if (!valid()) return false
        resolve(true)
        return true
      },
      onNegativeClick: () => resolve(false),
      onClose: () => resolve(false),
      onMaskClick: () => resolve(false),
      onEsc: () => resolve(false)
    })
  })

/** A dialog with one required input. Resolves null when dismissed */
const askText = async (title: string, confirmText: string, placeholder: string, password = false) => {
  const value = ref('')
  const confirmed = await ask(
    title,
    confirmText,
    () =>
      h(NInput, {
        value: value.value,
        'onUpdate:value': (next: string) => {
          value.value = next
        },
        type: password ? 'password' : 'textarea',
        maxlength: password ? 128 : 500,
        placeholder
      }),
    () => value.value.trim().length > 0
  )
  if (!confirmed) return null
  return password ? value.value : value.value.trim()
}

// Request failures already show a toast from imRequest, so callers only handle success
export const useSafety = () => {
  const report = async (targetType: ReportTarget, targetId: string) => {
    const reason = await askText(t('report_title'), t('report'), t('report_placeholder'))
    if (reason === null) return
    await ImRequestUtils.reportContent({ targetType, targetId, reason })
    window.$message.success(t('report_done'))
  }

  const refreshBlocked = async () => {
    const list = await ImRequestUtils.getBlockList()
    blocked.clear()
    for (const user of list) blocked.add(user.uid)
  }

  const toggleBlock = async (uid: string) => {
    if (blocked.has(uid)) {
      await ImRequestUtils.unblockUser({ uid })
      blocked.delete(uid)
      window.$message.success(t('unblock_done'))
      return
    }
    if (!(await ask(t('block_title'), t('block'), () => h('p', t('block_warning'))))) return
    await ImRequestUtils.blockUser({ uid, deadline: '' })
    blocked.add(uid)
    window.$message.success(t('block_done'))
  }

  /** Returns true once the server has deleted the account; the caller signs out locally */
  const deleteAccount = async () => {
    const password = await askText(t('delete_title'), t('delete_account'), t('delete_placeholder'), true)
    if (password === null) return false
    await ImRequestUtils.deleteAccount({ password })
    window.$message.success(t('delete_done'))
    return true
  }

  return { blocked, report, refreshBlocked, toggleBlock, deleteAccount }
}
