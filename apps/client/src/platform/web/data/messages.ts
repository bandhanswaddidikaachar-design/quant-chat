/** Local message history in IndexedDB, one database per account; the counterpart of the Rust SQLite store. */
import { request } from './api'
import { readSession } from './session'

export type WireMessage = {
  fromUser: { uid: string; nickname?: string | null }
  message: {
    id: string
    roomId: string
    type: number
    body: unknown
    messageMarks?: Record<string, { count: number; userMarked: boolean }>
    sendTime: number
    status?: unknown
  }
  oldMsgId?: string
  timeBlock?: number | null
}

type Row = { id: string; roomId: string; data: WireMessage }
type Cleared = { roomId: string; lastId: number }

const TIME_BLOCK_MS = 10 * 60 * 1000
const PREFIX = 'quantchat-web-'

let account = ''
let database: Promise<IDBDatabase> | null = null

const done = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })

const committed = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  })

export const useAccount = (uid: string) => {
  if (uid === account) return
  void database?.then((db) => db.close())
  database = null
  account = uid
}

const open = () => {
  // After a reload the app reads history before it restores the login.
  account ||= readSession()?.uid ?? ''
  if (!account) return Promise.reject(new Error('Please log in again'))
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(PREFIX + account, 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore('messages', { keyPath: 'id' }).createIndex('roomId', 'roomId')
      req.result.createObjectStore('deleted', { keyPath: 'id' })
      req.result.createObjectStore('cleared', { keyPath: 'roomId' })
    }
    req.onsuccess = () => {
      // Another tab signing out deletes the database, which waits for every connection.
      req.result.onversionchange = () => {
        req.result.close()
        database = null
      }
      resolve(req.result)
    }
    req.onerror = () => reject(req.error)
  })
  return database
}

/** Sign-out removes the history, so it does not stay behind on a shared computer. */
export const forgetAccount = async () => {
  const uid = account
  if (!uid) return
  useAccount('')
  await done(indexedDB.deleteDatabase(PREFIX + uid))
}

/** Copies out of Vue proxies, which IndexedDB cannot clone. */
export const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

export const putMessages = async (messages: WireMessage[]) => {
  const rows: Row[] = plain(messages)
    .filter((data) => data.message?.id && data.message.roomId)
    .map((data) => {
      delete data.oldMsgId
      data.message.id = String(data.message.id)
      data.message.roomId = String(data.message.roomId)
      data.message.sendTime = new Date(data.message.sendTime).getTime()
      return { id: data.message.id, roomId: data.message.roomId, data }
    })
  if (!rows.length) return
  const tx = (await open()).transaction(['messages', 'deleted', 'cleared'], 'readwrite')
  const finished = committed(tx)
  const [deleted, cleared] = await Promise.all([
    done(tx.objectStore('deleted').getAllKeys()),
    done(tx.objectStore('cleared').getAll() as IDBRequest<Cleared[]>)
  ])
  const hidden = new Set(deleted as string[])
  const clearedTo = new Map(cleared.map((c) => [c.roomId, c.lastId]))
  for (const row of rows) {
    if (hidden.has(row.id) || Number(row.id) <= (clearedTo.get(row.roomId) ?? 0)) continue
    tx.objectStore('messages').put(row)
  }
  await finished
}

/** Oldest first. */
const roomMessages = async (roomId: string): Promise<WireMessage[]> => {
  const store = (await open()).transaction('messages').objectStore('messages')
  const rows = await done(store.index('roomId').getAll(roomId) as IDBRequest<Row[]>)
  return rows
    .map((row) => row.data)
    .sort((a, b) => a.message.sendTime - b.message.sendTime || Number(a.message.id) - Number(b.message.id))
}

export const pageMessages = async (roomId: string, pageSize: number, cursor: string) => {
  const all = await roomMessages(roomId)
  const found = cursor ? all.findIndex((m) => m.message.id === cursor) : -1
  const end = found < 0 ? all.length : found
  const start = Math.max(0, end - pageSize)
  const list = all.slice(start, end).map((data, index) => {
    const gap = data.message.sendTime - (all[start + index - 1]?.message.sendTime ?? 0)
    return { ...data, timeBlock: index === 0 ? 1 : gap >= TIME_BLOCK_MS ? gap : null }
  })
  const isLast = start === 0
  return { list, isLast, cursor: isLast ? '' : list[0].message.id, total: all.length }
}

export const getMessage = async (id: string): Promise<WireMessage | undefined> => {
  const store = (await open()).transaction('messages').objectStore('messages')
  return (await done(store.get(id) as IDBRequest<Row | undefined>))?.data
}

export const deleteMessage = async (id: string) => {
  const tx = (await open()).transaction(['messages', 'deleted'], 'readwrite')
  tx.objectStore('messages').delete(id)
  tx.objectStore('deleted').put({ id })
  await committed(tx)
}

export const clearRoom = async (roomId: string) => {
  const all = await roomMessages(roomId)
  const tx = (await open()).transaction(['messages', 'cleared'], 'readwrite')
  for (const { message } of all) tx.objectStore('messages').delete(message.id)
  const lastId = all.reduce((max, m) => Math.max(max, Number(m.message.id) || 0), 0)
  tx.objectStore('cleared').put({ roomId, lastId })
  await committed(tx)
  return all.length
}

let syncing: Promise<void> | null = null

/** The server returns recent messages of every chat at once. */
export const syncMessages = (): Promise<void> => {
  syncing ??= request<WireMessage[] | null>('POST', 'im/chat/msg/list', { body: { async: true } })
    .then((messages) => putMessages(messages ?? []))
    .finally(() => {
      syncing = null
    })
  return syncing
}
