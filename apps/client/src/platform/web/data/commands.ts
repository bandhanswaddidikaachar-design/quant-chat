/** The Tauri commands the phone layout calls, implemented for the browser. */
import routes from 'virtual:qc-routes'
import { tempFile } from '../tauri/fs'
import { API_URL, ApiError, refreshTokens, request } from './api'
import {
  clearRoom,
  deleteMessage,
  forgetAccount,
  getMessage,
  pageMessages,
  plain,
  putMessages,
  syncMessages,
  useAccount,
  type WireMessage
} from './messages'
import { clearSession, deviceId, readSession, writeSession } from './session'
import * as socket from './socket'
import { upload } from './upload'

// Command arguments mirror the Rust signatures; each caller already types its own.
type Command = (args: any) => unknown

type LoginData = {
  account: string
  password: string
  deviceType: string
  systemType: string
  grantType: string
  isAutoLogin: boolean
  uid?: string | null
}

type Member = { roleId?: number; activeStatus?: number; name: string }

const login = async (data: LoginData) => {
  if (data.isAutoLogin) {
    const session = readSession()
    if (!session || (data.uid && session.uid !== data.uid)) throw new Error('Automatic sign-in failed. Please log in again')
    useAccount(session.uid)
    // Rotating proves the session is still valid before the app opens.
    await refreshTokens(session.token)
    await syncMessages()
    return { ...readSession(), client: deviceId(), expire: '' }
  }
  const result = await request<{ uid: string; token: string; refreshToken: string }>('POST', 'oauth/anyTenant/login', {
    body: {
      account: data.account,
      password: data.password,
      deviceType: data.deviceType,
      systemType: data.systemType,
      grantType: data.grantType,
      clientId: deviceId()
    }
  })
  writeSession({ uid: result.uid, token: result.token, refreshToken: result.refreshToken })
  useAccount(result.uid)
  await syncMessages()
  return result
}

const members = async (roomId: string) => {
  const list = (await request<Member[] | null>('GET', 'im/room/group/listMember', { params: { roomId } })) ?? []
  return list.sort(
    (a, b) =>
      (a.roleId ?? 0) - (b.roleId ?? 0) ||
      (a.activeStatus ?? 255) - (b.activeStatus ?? 255) ||
      a.name.localeCompare(b.name)
  )
}

/** Features with no browser counterpart that the app may call anyway. */
const ignored: Command = () => null
const IGNORED = [
  'set_complete',
  'hide_splash_screen',
  'set_webview_keyboard_adjustment',
  'trigger_haptic_feedback',
  'request_ios_badge_authorization',
  'set_ios_badge',
  'set_height',
  'push_window_payload',
  'get_window_payload',
  'save_user_info',
  'update_user_last_opt_time',
  'update_settings',
  'ws_update_config',
  'ws_set_app_background_state'
]

export const commands: Record<string, Command> = {
  ...Object.fromEntries(IGNORED.map((name): [string, Command] => [name, ignored])),

  is_app_state_ready: () => true,
  get_settings: () => ({
    database: { sqlite_file: '' },
    backend: { base_url: API_URL, ws_url: `${API_URL.replace(/^http/, 'ws')}/api/ws/ws` }
  }),

  login_command: ({ data }) => login(data),
  get_user_tokens: () => {
    const session = readSession()
    if (session) useAccount(session.uid)
    return { token: session?.token ?? null, refreshToken: session?.refreshToken ?? null }
  },
  update_token: ({ req }) => {
    if (req.uid) useAccount(req.uid)
    writeSession({ uid: req.uid || readSession()?.uid || '', token: req.token, refreshToken: req.refreshToken })
  },
  remove_tokens: async () => {
    clearSession()
    await forgetAccount()
  },
  switch_user_database: ({ uid }) => useAccount(uid),

  im_request_command: ({ url, body, params }) => {
    const route = routes[url]
    if (!route) throw new Error(`Invalid URL: ${url}`)
    return request(route[0], route[1], { body, params })
  },

  list_contacts_command: () => request('GET', 'im/chat/contact/list'),
  hide_contact_command: ({ data }) => request('POST', 'im/chat/setHide', { body: data }),

  page_msg: ({ param }) => pageMessages(String(param.roomId), param.pageSize, param.cursor ?? ''),
  sync_messages: () => syncMessages(),
  send_msg: ({ data, successChannel, errorChannel }) => {
    const payload = plain(data)
    // Like the Rust command, return at once and report the outcome on a channel.
    void request<WireMessage>('POST', 'im/chat/msg', { body: payload }).then(
      async (sent) => {
        await putMessages([sent]).catch((error) => console.error('[web] failed to store a message', error))
        successChannel.onmessage({ ...sent, oldMsgId: payload.id })
      },
      (error) => {
        console.error('[web] send failed', error)
        errorChannel.onmessage(payload.id)
      }
    )
  },
  save_msg: ({ data }) => putMessages([data]),
  delete_message: ({ messageId }) => deleteMessage(String(messageId)),
  delete_room_messages: ({ roomId }) => clearRoom(String(roomId)),
  update_message_recall_status: async ({ messageId, messageType, messageBody }) => {
    const stored = await getMessage(String(messageId))
    if (!stored) return
    let body: unknown = { content: messageBody }
    try {
      body = JSON.parse(messageBody)
    } catch {
      // plain text
    }
    stored.message.type = messageType
    stored.message.body = body
    await putMessages([stored])
  },
  save_message_mark: async ({ data }) => {
    const stored = await getMessage(String(data.msgId))
    if (!stored) return
    stored.message.messageMarks = {
      ...stored.message.messageMarks,
      [data.markType]: { count: data.markCount, userMarked: String(data.uid) === readSession()?.uid }
    }
    await putMessages([stored])
  },

  get_room_members: ({ roomId }) => members(roomId),
  cursor_page_room_members: async ({ param }) => {
    const list = await members(param.roomId)
    return { list, cursor: '', isLast: true, total: list.length }
  },
  page_room: ({ pageParam }) => request('GET', 'im/room/group/list', { params: pageParam }),
  update_my_room_info: ({ myRoomInfo }) => request('POST', 'im/room/updateMyRoomInfo', { body: myRoomInfo }),
  get_files_meta: () => [],
  upload_file_put: async ({ url, path, headers, onProgress }) => {
    const file = tempFile(path)
    if (!file) throw new Error(`No local file in the web app: ${path}`)
    await upload(url, path, file, headers?.['Content-Type'])
    onProgress?.onmessage({ progressTotal: file.size, total: file.size })
  },

  ws_init_connection: () => socket.connect(),
  ws_disconnect: () => socket.disconnect(),
  ws_force_reconnect: () => socket.reconnect(),
  ws_send_message: ({ params }) => socket.sendFrame(params.data),
  ws_get_state: () => socket.socketState(),
  ws_is_connected: () => socket.socketState() === 'CONNECTED'
}

export const run = async (command: string, args: unknown) => {
  if (!Object.hasOwn(commands, command)) throw new ApiError(0, `Not available in the web app yet (${command})`)
  return commands[command](args ?? {})
}
