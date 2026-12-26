/** Stories. Contract: apps/api/docs/stories-api.md */
import { ImUrlEnum } from '@/enums'
import { imRequest } from '@/utils/ImRequestUtils'

export type Story = {
  storyId: string
  content: string
  /** 0 text, 1 image, 2 video */
  mediaType: 0 | 1 | 2
  url: string
  createTime: number
  expireTime: number
  viewed: boolean
  viewCount: number | null
}

export type StoryAuthor = {
  uid: string
  userName: string
  userAvatar: string
  hasUnviewed: boolean
  stories: Story[]
}

export type StoryViewer = { uid: string; userName: string; userAvatar: string; viewTime: number }

export const createStory = (body: { mediaType: 0 | 1 | 2; url?: string; content?: string }) =>
  imRequest<{ storyId: string }>({ url: ImUrlEnum.STORY_CREATE, body })

export const removeStory = (storyId: string) => imRequest({ url: ImUrlEnum.STORY_DELETE, body: { storyId } })

export const getStoryFeed = () => imRequest<StoryAuthor[]>({ url: ImUrlEnum.STORY_FEED })

export const markStoryViewed = (storyId: string) =>
  imRequest({ url: ImUrlEnum.STORY_VIEW, body: { storyId } }, { showError: false })

export const getStoryViewers = (storyId: string) =>
  imRequest<StoryViewer[]>({ url: ImUrlEnum.STORY_VIEWERS, params: { storyId } })
