/** Channels and Official Accounts. Contract: apps/api/docs/channels-api.md */
import { ImUrlEnum } from '@/enums'
import { imRequest } from '@/utils/ImRequestUtils'

export type ChannelKind = 'channel' | 'official'

export type Channel = {
  channelId: string
  kind: ChannelKind
  handle: string
  name: string
  about: string
  avatar: string
  verified: boolean
  followerCount: number
  isFollowing: boolean
  isOwner: boolean
  unreadCount: number
  lastPostTime: number | null
}

export type ChannelPost = {
  postId: string
  channelId: string
  content: string
  /** 0 text, 1 images, 2 video */
  mediaType: 0 | 1 | 2
  urls: string[]
  createTime: number
}

export type ChannelPostPage = { cursor: string; isLast: boolean; list: ChannelPost[] }

export const createChannel = (body: { kind: ChannelKind; handle: string; name: string; about: string }) =>
  imRequest<{ channelId: string }>({ url: ImUrlEnum.CHANNEL_CREATE, body })

export const removeChannel = (channelId: string) =>
  imRequest({ url: ImUrlEnum.CHANNEL_DELETE, body: { channelId } })

export const getChannel = (channelId: string) =>
  imRequest<Channel>({ url: ImUrlEnum.CHANNEL_DETAIL, params: { channelId } })

export const getFollowingChannels = () => imRequest<Channel[]>({ url: ImUrlEnum.CHANNEL_FOLLOWING })

export const searchChannels = (key: string) =>
  imRequest<Channel[]>({ url: ImUrlEnum.CHANNEL_SEARCH, params: { key } })

export const followChannel = (channelId: string, follow: boolean) =>
  imRequest({ url: follow ? ImUrlEnum.CHANNEL_FOLLOW : ImUrlEnum.CHANNEL_UNFOLLOW, body: { channelId } })

export const markChannelRead = (channelId: string) =>
  imRequest({ url: ImUrlEnum.CHANNEL_READ, body: { channelId } }, { showError: false })

export const getChannelPosts = (channelId: string, cursor: string) =>
  imRequest<ChannelPostPage>({ url: ImUrlEnum.CHANNEL_POSTS, params: { channelId, cursor, pageSize: 20 } })

export const publishChannelPost = (body: {
  channelId: string
  content: string
  mediaType: 0 | 1 | 2
  urls: string[]
}) => imRequest<{ postId: string }>({ url: ImUrlEnum.CHANNEL_POST_CREATE, body })

export const removeChannelPost = (postId: string) =>
  imRequest({ url: ImUrlEnum.CHANNEL_POST_DELETE, body: { postId } })
