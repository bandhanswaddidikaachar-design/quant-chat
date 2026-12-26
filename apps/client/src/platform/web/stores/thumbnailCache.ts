/**
 * Replaces @/stores/thumbnailCache in the web build. A browser cannot save files and already caches images,
 * so the native store would only download each picture again and fail to write it.
 */
import { defineStore } from 'pinia'
import { StoresEnum } from '@/enums'

type Request = { url: string; msgId: string; roomId: string; kind: string }

export const useThumbnailCacheStore = defineStore(StoresEnum.THUMBNAIL_CACHE, () => {
  const enqueueThumbnail = async (_request: Request): Promise<string | null> => null
  const getStatus = (_url: string) => undefined
  const invalidate = (_url: string) => {}

  return { enqueueThumbnail, getStatus, invalidate }
})
