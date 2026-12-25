import { defineStore } from 'pinia'
import { StoresEnum } from '@/enums'

/** Average colour of the opaque pixels */
const averageColor = (img: HTMLImageElement) => {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 16
  const context = canvas.getContext('2d')
  if (!context) return null
  context.drawImage(img, 0, 0, 16, 16)
  const { data } = context.getImageData(0, 0, 16, 16)
  const sum = [0, 0, 0]
  let count = 0
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue
    sum[0] += data[i]
    sum[1] += data[i + 1]
    sum[2] += data[i + 2]
    count++
  }
  return count ? sum.map((value) => Math.round(value / count)) : null
}

// 状态图标颜色
const ensureStateColor = (state?: STO.UserState) => {
  if (!state || state.bgColor || !state.url) return

  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.src = state.url
  img.onload = async () => {
    try {
      const colors = averageColor(img)
      if (colors) {
        state.bgColor = `rgba(${colors.join(',')}, 0.4)`
      }
    } catch (error) {
      console.warn('[userStatus] Failed to extract status icon color:', error)
    }
  }
}

export const useUserStatusStore = defineStore(
  StoresEnum.USER_STATE,
  () => {
    /** 在线状态列表 */
    const stateList = ref<STO.UserState[]>([])

    const stateId = ref<string>('1')

    const currentState = computed(() => {
      const item = stateList.value.find((state: { id: string }) => state.id === stateId.value)

      if (!item) {
        const defaultItem = stateList.value.find((state: { id: string }) => state.id === '1')
        if (defaultItem) {
          ensureStateColor(defaultItem)
          return defaultItem
        }
      }

      if (item) {
        ensureStateColor(item)
      }
      return item as STO.UserState
    })

    watch(
      stateList,
      (list) => {
        list.forEach((state: any) => ensureStateColor(state))
      },
      { immediate: true }
    )

    return {
      stateList,
      stateId,
      currentState
    }
  },
  {
    share: {
      enable: true,
      initialize: true
    }
  }
)
