import { NAvatar, NButton } from 'naive-ui'
import { useNoticeStore } from '@/stores/notice.ts'
import { useI18nGlobal } from '@/services/i18n'
import { handRelativeTime } from '@/utils/ComputedTime'

const { systemNotice } = storeToRefs(useNoticeStore())
const { t } = useI18nGlobal()
const SysNTF = null
if (!systemNotice.value) {
  const SysNTF = window.$notification.create({
    title: () => <p class="text-14px pl-10px">{t('systemNotification.title')}</p>,
    content: () => <p class="text-12px pl-10px">{t('systemNotification.content')}</p>,
    meta: () => <p class="text-12px pl-10px">{handRelativeTime('2024/11/28 16:48:32')}</p>,
    closable: false,
    avatar: () => <NAvatar class="flex-shrink-0" size={44} src="/logo.png" round />,
    action: () => (
      <NButton
        text
        type="primary"
        onClick={() => {
          systemNotice.value = true
          SysNTF.destroy()
        }}>
        <p class="text-(12px #13987f)">{t('systemNotification.read')}</p>
      </NButton>
    )
  })
}

export default SysNTF
