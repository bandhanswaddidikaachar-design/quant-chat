/** Realtime connection; the browser counterpart of websocket/client.rs. */
import { emit } from '../tauri/event'
import { API_URL, request, signOutLocally } from './api'
import { putMessages, syncMessages, type WireMessage } from './messages'
import { deviceId, readSession } from './session'

export type SocketState = 'DISCONNECTED' | 'CONNECTING' | 'CONNECTED' | 'RECONNECTING' | 'ERROR'

// The server answers this frame without waking the user's Durable Object.
const PING = '{"type":"2"}'
const PING_EVERY_MS = 30_000
const DEAD_AFTER_MS = 75_000
const MAX_DELAY_MS = 30_000
const REPLACED = 4000
const SIGNED_OUT = 4001

/** Server frame type to the event name the app listens for. */
const EVENTS: Record<string, string> = {
  loginSuccess: 'ws-login-success',
  receiveMessage: 'ws-receive-message',
  msgRecall: 'ws-msg-recall',
  msgMarkItem: 'ws-msg-mark-item',
  online: 'ws-online',
  offline: 'ws-offline',
  userStateChange: 'ws-user-state-change',
  notifyEvent: 'ws-request-notify-event',
  groupSetAdmin: 'ws-group-set-admin-success',
  newApply: 'ws-request-new-apply',
  requestApprovalFriend: 'ws-request-approval-friend',
  memberChange: 'ws-member-change',
  roomInfoChange: 'ws-room-info-change',
  myRoomInfoChange: 'ws-my-room-info-change',
  roomGroupNoticeMsg: 'ws-room-group-notice-msg',
  roomEditGroupNoticeMsg: 'ws-room-edit-group-notice-msg',
  roomDissolution: 'ws-room-dissolution',
  tokenExpired: 'ws-token-expired',
  invalidUser: 'ws-invalid-user',
  deleteFriend: 'ws-delete-friend',
  feedSendMsg: 'ws-feed-send-msg',
  feedNotify: 'ws-feed-notify'
}

let socket: WebSocket | null = null
let state: SocketState = 'DISCONNECTED'
let wanted = false
let hadConnection = false
let attempts = 0
let lastPong = 0
let pingTimer = 0
let retryTimer = 0

export const socketState = () => state

const setState = (next: SocketState, isReconnection = false) => {
  state = next
  void emit('websocket-event', { type: 'connectionStateChanged', state: next, isReconnection })
}

export const sendFrame = (data: unknown) => {
  if (socket?.readyState !== WebSocket.OPEN) throw new Error('Not connected')
  socket.send(JSON.stringify(data))
}

const receive = (text: string) => {
  let frame: { type?: unknown; data?: unknown }
  try {
    frame = JSON.parse(text)
  } catch {
    return
  }
  const type = String(frame.type)
  if (type === '3') {
    lastPong = Date.now()
    return
  }
  if (type === 'receiveMessage') {
    const data = frame.data as WireMessage
    if (data?.message?.id) {
      // Acknowledge once stored, so an unsaved message is replayed on the next connect.
      void putMessages([data])
        .then(() => sendFrame({ type: '15', data: { msgId: data.message.id, timestamp: Date.now() } }))
        .catch((error) => console.error('[web] failed to store a message', error))
    }
  }
  if (Object.hasOwn(EVENTS, type)) void emit(EVENTS[type], frame.data)
}

const drop = () => {
  window.clearInterval(pingTimer)
  window.clearTimeout(retryTimer)
  if (!socket) return
  socket.onopen = socket.onmessage = socket.onclose = null
  socket.close(1000)
  socket = null
}

const scheduleRetry = () => {
  window.clearTimeout(retryTimer)
  const delay = Math.min(MAX_DELAY_MS, 1000 * 2 ** attempts++)
  retryTimer = window.setTimeout(open, delay)
}

const open = () => {
  drop()
  const session = readSession()
  if (!wanted || !session) return
  const url = new URL(`${API_URL.replace(/^http/, 'ws')}/api/ws/ws`)
  url.searchParams.set('clientId', deviceId())
  url.searchParams.set('Token', session.token)
  setState(hadConnection ? 'RECONNECTING' : 'CONNECTING')
  const current = new WebSocket(url)
  socket = current
  let opened = false

  current.onopen = async () => {
    opened = true
    attempts = 0
    lastPong = Date.now()
    pingTimer = window.setInterval(() => {
      if (Date.now() - lastPong > DEAD_AFTER_MS) return open()
      if (current.readyState === WebSocket.OPEN) current.send(PING)
    }, PING_EVERY_MS)
    const reconnected = hadConnection
    hadConnection = true
    // Fetch what was missed before the app re-reads its lists.
    await syncMessages().catch((error) => console.error('[web] sync failed', error))
    if (socket === current) setState('CONNECTED', reconnected)
  }
  current.onmessage = (event) => receive(String(event.data))
  current.onclose = (event) => {
    window.clearInterval(pingTimer)
    socket = null
    setState('DISCONNECTED')
    if (event.code === SIGNED_OUT) {
      wanted = false
      return signOutLocally()
    }
    // Another tab took over this browser's socket. Take it back only when this tab is used again.
    if (event.code === REPLACED) return
    // A refused upgrade is invisible to scripts; an HTTP call refreshes or ends the session.
    if (!opened) void request('POST', 'oauth/check').catch(() => {})
    scheduleRetry()
  }
}

const wake = () => {
  if (wanted && !socket && document.visibilityState === 'visible') open()
}
window.addEventListener('online', wake)
window.addEventListener('focus', wake)
document.addEventListener('visibilitychange', wake)

export const connect = () => {
  if (wanted && socket && socket.readyState <= WebSocket.OPEN) return
  wanted = true
  attempts = 0
  open()
}

export const reconnect = () => {
  wanted = true
  attempts = 0
  open()
}

export const disconnect = () => {
  wanted = false
  hadConnection = false
  drop()
  setState('DISCONNECTED')
}
