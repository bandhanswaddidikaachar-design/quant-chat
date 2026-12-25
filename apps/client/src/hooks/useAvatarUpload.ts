import { useI18nGlobal } from '@/services/i18n'
import { UploadSceneEnum } from '@/enums'
import { UploadProviderEnum, useUpload } from './useUpload'

export interface AvatarUploadOptions {
  // 上传成功后的回调函数，参数为下载URL
  onSuccess?: (downloadUrl: string) => void
  // 上传场景，默认为头像
  scene?: UploadSceneEnum
  // 文件大小限制（KB），默认为150KB
  sizeLimit?: number
}

/**
 * 上传头像的hook
 * @param options 上传配置
 */
export const useAvatarUpload = (options: AvatarUploadOptions = {}) => {
  const { onSuccess, scene = UploadSceneEnum.AVATAR, sizeLimit = 150 } = options

  const fileInput = ref<HTMLInputElement>()
  const localImageUrl = ref('')
  const showCropper = ref(false)
  const cropperRef = ref()

  // 打开文件选择器
  const openFileSelector = () => {
    fileInput.value?.click()
  }

  // 处理文件选择
  const handleFileChange = (e: Event) => {
    const file = (e.target as HTMLInputElement).files?.[0]
    if (file) {
      const img = new Image()
      const url = URL.createObjectURL(file)
      img.onload = () => {
        localImageUrl.value = url
        nextTick(() => {
          showCropper.value = true
        })
      }
      img.onerror = () => {
        window.$message.error(useI18nGlobal().t('logic2-hooks.useAvatarUpload.imageLoadFailed'))
        URL.revokeObjectURL(url)
      }
      img.src = url
    }
  }

  // 校验头像更改条件
  const openAvatarCropper = () => {
    fileInput.value?.click()
  }

  // 处理裁剪
  const handleCrop = async (cropBlob: Blob) => {
    try {
      const fileName = `avatar_${Date.now()}.webp`
      const file = new File([cropBlob], fileName, { type: 'image/webp' })

      // 检查裁剪后的文件大小
      if (file.size > sizeLimit * 1024) {
        window.$message.error(
          useI18nGlobal().t('logic2-hooks.useAvatarUpload.sizeExceeded', {
            limit: sizeLimit,
            size: Math.round(file.size / 1024)
          })
        )
        // 结束加载状态
        cropperRef.value?.finishLoading()
        return
      }

      // 先设置图片URL，等待图片加载完成后再显示裁剪窗口
      const allowedTypes = ['image/jpeg', 'image/png', 'image/webp']
      if (!allowedTypes.includes(file.type)) {
        window.$message.error(useI18nGlobal().t('logic2-hooks.useAvatarUpload.formatUnsupported'))
        // 结束加载状态
        cropperRef.value?.finishLoading()
        return
      }

      // 使用useUpload中的七牛云上传功能
      const { uploadFile, fileInfo } = useUpload()

      // 执行上传，使用七牛云上传方式
      await uploadFile(file, {
        provider: UploadProviderEnum.QINIU,
        enableDeduplication: true,
        scene: scene
      })

      // 获取下载URL
      const downloadUrl = fileInfo.value?.downloadUrl || ''

      // 调用成功回调
      if (onSuccess) {
        onSuccess(downloadUrl)
      }

      // 清理资源
      if (localImageUrl.value) {
        URL.revokeObjectURL(localImageUrl.value)
      }
      localImageUrl.value = ''
      if (fileInput.value) {
        fileInput.value.value = ''
      }

      // 结束加载状态
      cropperRef.value?.finishLoading()
      // 关闭裁剪窗口
      showCropper.value = false
    } catch (error) {
      console.error('上传头像失败:', error)
      window.$message.error(useI18nGlobal().t('logic2-hooks.useAvatarUpload.uploadFailed'))
      // 发生错误时也需要结束加载状态
      cropperRef.value?.finishLoading()
    }
  }

  return {
    fileInput,
    localImageUrl,
    showCropper,
    cropperRef,
    openFileSelector,
    handleFileChange,
    handleCrop,
    openAvatarCropper
  }
}
