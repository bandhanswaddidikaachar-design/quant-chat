/** QR codes for add friend and join group. Contract: apps/api/docs/qr-api.md (#39). */
import { ImUrlEnum } from '@/enums'
import { imRequest } from '@/utils/ImRequestUtils'

export type QrPayload = { payload: string; expireTime: number }

export type ResolvedUser = {
  kind: 'user'
  uid: string
  name: string
  avatar: string
  account: string
  isFriend: boolean
}

export type ResolvedGroup = {
  kind: 'group'
  roomId: string
  name: string
  avatar: string
  memberNum: number
  isMember: boolean
}

export type ResolvedQr = ResolvedUser | ResolvedGroup

/** The payload the QR image holds, as returned by the server */
export const getMyQr = () => imRequest<QrPayload>({ url: ImUrlEnum.QR_USER })

export const revokeMyQr = () => imRequest({ url: ImUrlEnum.QR_USER_REVOKE })

export const getGroupQr = (roomId: string) => imRequest<QrPayload>({ url: ImUrlEnum.QR_GROUP, params: { roomId } })

export const revokeGroupQr = (roomId: string) => imRequest({ url: ImUrlEnum.QR_GROUP_REVOKE, body: { roomId } })

/** Reads a scanned code. Errors (expired, revoked, blocked) show a toast from imRequest. */
export const resolveQr = (code: string) => imRequest<ResolvedQr>({ url: ImUrlEnum.QR_RESOLVE, body: { code } })

export const joinGroupByQr = (code: string) =>
  imRequest<{ roomId: string }>({ url: ImUrlEnum.QR_JOIN, body: { code } })
