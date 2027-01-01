import { SessionState } from '@nemux/shared'
import { createSignaling, type Signaling } from '@nemux/signaling'
import { defineStore } from 'pinia'
import { ref, shallowRef } from 'vue'
import { t } from '../i18n'
import { services } from '../lib/services'
import { useRooms } from './rooms'
import { useUi } from './ui'

const TYPING_TIMEOUT_MS = 15_000

/**
 * Owns the signaling connection and the one Talk session of this window. During a call the
 * session stays with the call, other conversations are then read without joining them.
 */
export const useRealtime = defineStore('realtime', () => {
  const signaling = shallowRef<Signaling | null>(null)
  const joined = ref('')
  const pinned = ref('')
  const typing = ref(new Map<string, { name: string; until: number }>())
  let creating: Promise<Signaling> | null = null
  let queue: Promise<unknown> = Promise.resolve()

  function connection(): Promise<Signaling> {
    creating ??= (async () => {
      const api = services().api
      const instance = createSignaling(api, await api.signalingSettings())
      const rooms = useRooms()
      instance.on('roomsChanged', () => void rooms.refresh())
      instance.on('message', (message) => {
        if (message.type !== 'startedTyping' && message.type !== 'stoppedTyping') return
        const user = instance.users.find((item) => item.sessionId === message.from)
        if (!user || user.userId === services().user.id) return
        const next = new Map(typing.value)
        if (message.type === 'startedTyping') {
          next.set(user.sessionId, {
            name: user.displayName || user.userId || t('common.unknown'),
            until: Date.now() + TYPING_TIMEOUT_MS,
          })
        } else {
          next.delete(user.sessionId)
        }
        typing.value = next
      })
      instance.on('users', (users) => {
        const present = new Set(users.map((user) => user.sessionId))
        typing.value = new Map([...typing.value].filter(([id]) => present.has(id)))
      })
      instance.on('sessionLost', (reason) => {
        joined.value = ''
        if (reason === 'conflict') useUi().toast(t('chat.sessionConflict'))
      })
      signaling.value = instance
      return instance
    })().catch((error) => {
      creating = null
      throw error
    })
    return creating
  }

  /** Joins and leaves run strictly one after another. */
  function enqueue<T>(action: () => Promise<T>): Promise<T> {
    const result = queue.then(action, action)
    queue = result.catch(() => undefined)
    return result
  }

  function enter(token: string): Promise<void> {
    return enqueue(async () => {
      if (joined.value === token || (pinned.value && pinned.value !== token)) return
      const { api } = services()
      if (joined.value) await api.leaveRoom(joined.value).catch(() => undefined)
      joined.value = ''
      typing.value = new Map()
      const instance = await connection()
      const room = await api.joinRoom(token)
      useRooms().upsert(room)
      joined.value = token
      await instance.joinRoom(token, room.sessionId)
      if (document.hidden) await setVisible(false)
    })
  }

  function exit(token: string): Promise<void> {
    return enqueue(async () => {
      if (joined.value !== token || pinned.value === token) return
      joined.value = ''
      typing.value = new Map()
      await signaling.value?.leaveRoom()
      await services()
        .api.leaveRoom(token)
        .catch(() => undefined)
    })
  }

  async function setVisible(visible: boolean): Promise<void> {
    if (!joined.value || pinned.value || !services().capabilities.has('session-state')) return
    await services()
      .api.setSessionState(joined.value, visible ? SessionState.Active : SessionState.Inactive)
      .catch(() => undefined)
  }

  function sendTyping(active: boolean): void {
    const instance = signaling.value
    if (!instance || !joined.value) return
    if (services().capabilities.config<number>('chat', 'typing-privacy', 0) !== 0) return
    for (const user of instance.users) {
      if (user.sessionId === instance.sessionId || user.internal) continue
      instance.send({ type: active ? 'startedTyping' : 'stoppedTyping', to: user.sessionId })
    }
  }

  function start(): void {
    document.addEventListener('visibilitychange', () => void setVisible(!document.hidden))
    setInterval(() => {
      const now = Date.now()
      if ([...typing.value.values()].some((entry) => entry.until < now)) {
        typing.value = new Map([...typing.value].filter(([, entry]) => entry.until >= now))
      }
    }, 3000)
    // With the High Performance Backend this delivers changes of the conversation list.
    if (services().capabilities.config<string>('signaling', 'mode', 'internal') === 'external') {
      void connection().catch(() => undefined)
    }
  }

  function stop(): void {
    signaling.value?.close()
  }

  return { signaling, joined, pinned, typing, connection, enter, exit, sendTyping, start, stop }
})
