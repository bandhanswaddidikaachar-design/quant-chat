import { save } from '@tauri-apps/plugin-dialog'
import type { useDownload } from '@/hooks/useDownload'
import { useI18nGlobal } from '@/services/i18n'
import { extractFileName } from './Formatting'

const VIDEO_FILE_EXTENSIONS = ['mp4', 'avi', 'mov', 'wmv', 'flv', 'webm'] as const

type DownloadFileFn = ReturnType<typeof useDownload>['downloadFile']

type SaveAttachmentOptions = {
  url?: string
  downloadFile: DownloadFileFn
  defaultFileName?: string
  filters?: Array<{ name: string; extensions: string[] }>
  successMessage?: string
  errorMessage?: string
}

const normalizeSavePath = (path: string) => path.replace(/\\/g, '/')

const saveAttachmentAs = async ({
  url,
  downloadFile,
  defaultFileName,
  filters,
  successMessage,
  errorMessage
}: SaveAttachmentOptions) => {
  if (!url) {
    window.$message.error(useI18nGlobal().t('logic2-hooks.attachmentSaver.notFoundLink'))
    return
  }

  const filename = defaultFileName || extractFileName(url)

  try {
    const savePath = await save({
      defaultPath: filename,
      filters
    })

    if (!savePath) return

    const normalizedPath = normalizeSavePath(savePath)
    await downloadFile(url, normalizedPath)

    if (successMessage) {
      window.$message.success(successMessage)
    }
  } catch (error) {
    console.error(errorMessage || '保存文件失败:', error)
    if (errorMessage) {
      window.$message.error(errorMessage)
    }
  }
}

export const saveVideoAttachmentAs = async (options: SaveAttachmentOptions) => {
  await saveAttachmentAs({
    filters: options.filters || [
      {
        name: 'Video',
        extensions: [...VIDEO_FILE_EXTENSIONS]
      }
    ],
    successMessage: options.successMessage || useI18nGlobal().t('logic2-hooks.attachmentSaver.videoSaved'),
    errorMessage: options.errorMessage || useI18nGlobal().t('logic2-hooks.attachmentSaver.saveVideoFailed'),
    ...options
  })
}

export const saveFileAttachmentAs = async (options: SaveAttachmentOptions) => {
  await saveAttachmentAs({
    successMessage: options.successMessage || useI18nGlobal().t('logic2-hooks.attachmentSaver.fileDownloaded'),
    errorMessage: options.errorMessage || useI18nGlobal().t('logic2-hooks.attachmentSaver.saveFileFailed'),
    ...options
  })
}
