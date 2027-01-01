import { Backoff, type ChatMessage, type RichObject, type Room, sleep } from '@nemux/shared'
import { ApiError, NetworkError } from '@nemux/talk-api'
import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import { errorText } from '../lib/errors'
import { services } from '../lib/services'
import { t } from '../i18n'
import { useRealtime } from './realtime'
import { useRooms } from './rooms'
import { useUi } from './ui'

/** "unconfirmed": the answer got lost, so the message may or may not exist on the server. */
export type OutboxState = 'sending' | 'failed' | 'unconfirmed'

export interface OutboxItem {
  referenceId: string
  text: string
  timestamp: number
  replyTo?: number
  threadId?: number
  state: OutboxState
}

export interface Upload {
  id: string
  name: string
  progress: number
  abort: AbortController
}

const PAGE = 50
const MAX_IN_MEMORY = 400

/** Events that change another message and are not shown on their own. */
const INVISIBLE = new Set([
  'reaction', 'reaction_revoked', 'reaction_deleted', 'message_deleted', 'message_edited', 'poll_voted',
  'thread_created', 'thread_renamed',
]) // prettier-ignore

export function createReferenceId(): string {
  return [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Merges pages and poll results; the id decides, so a repeated answer never duplicates. */
export function mergeMessages(current: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  if (!incoming.length) return current
  const byId = new Map(current.map((message) => [message.id, message]))
  for (const message of incoming) {
    const target = message.parent
    // Edits, deletions and reactions arrive as an event carrying the updated original.
    if (INVISIBLE.has(message.systemMessage)) {
      if (target && 'message' in target) {
        const known = byId.get(target.id)
        if (known)
          byId.set(target.id, { ...target, reactionsSelf: target.reactionsSelf ?? known.reactionsSelf })
      }
      if (message.systemMessage === 'thread_created' || message.systemMessage === 'thread_renamed') continue
    } else {
      byId.set(message.id, message)
    }
  }
  return [...byId.values()].sort((a, b) => a.id - b.id)
}

export const useChat = defineStore('chat', () => {
  const token = ref('')
  const threadId = ref<number>()
  const messages = shallowRef<ChatMessage[]>([])
  const outbox = ref<OutboxItem[]>([])
  const uploads = ref<Upload[]>([])
  const loading = ref(false)
  const loadingOlder = ref(false)
  const hasOlder = ref(false)
  /** False while an older part is shown after jumping to a search result. */
  const atLatest = ref(true)
  const error = shallowRef<unknown>(null)
  const offline = ref(false)
  const lastCommonRead = ref(0)
  const unreadFrom = ref(0)
  const room = computed<Room | undefined>(() => useRooms().byToken.get(token.value))
  const busy = computed(
    () => uploads.value.length > 0 || outbox.value.some((item) => item.state === 'sending'),
  )
  let controller = new AbortController()
  let lastKnown = 0

  function accept(incoming: ChatMessage[]): void {
    messages.value = mergeMessages(messages.value, incoming)
    const references = new Set(incoming.map((message) => message.referenceId).filter(Boolean))
    if (references.size) outbox.value = outbox.value.filter((item) => !references.has(item.referenceId))
  }

  async function open(nextToken: string, thread?: number): Promise<void> {
    close()
    token.value = nextToken
    threadId.value = thread
    controller = new AbortController()
    const { signal } = controller
    loading.value = true
    error.value = null
    const { api } = services()
    try {
      let info = useRooms().byToken.get(nextToken)
      if (!info) {
        info = await api.room(nextToken)
        useRooms().upsert(info)
      }
      if (signal.aborted) return
      // Needed for presence and typing; reading the chat works without it.
      void useRealtime()
        .enter(nextToken)
        .catch(() => undefined)
      unreadFrom.value = info.unreadMessages ? info.lastReadMessage : 0
      const page = await api.history(nextToken, { limit: PAGE, threadId: thread, includeLast: true })
      if (signal.aborted) return
      lastCommonRead.value = page.lastCommonRead ?? info.lastCommonReadMessage
      hasOlder.value = page.messages.length >= PAGE
      lastKnown = Math.max(0, ...page.messages.map((message) => message.id))
      accept(page.messages)
      loading.value = false
      await markRead()
      void listen(signal)
    } catch (reason) {
      if (!signal.aborted) error.value = reason
    } finally {
      if (!signal.aborted) loading.value = false
    }
  }

  function close(): void {
    controller.abort()
    if (token.value) void useRealtime().exit(token.value)
    token.value = ''
    threadId.value = undefined
    messages.value = []
    outbox.value = []
    atLatest.value = true
    hasOlder.value = false
    offline.value = false
  }

  async function listen(signal: AbortSignal): Promise<void> {
    const backoff = new Backoff({ initialMs: 1000, maxMs: 30_000 })
    while (!signal.aborted) {
      try {
        const page = await services().api.poll(token.value, {
          after: lastKnown,
          lastCommonRead: lastCommonRead.value,
          threadId: threadId.value,
          signal,
        })
        if (signal.aborted) return
        backoff.reset()
        offline.value = false
        if (page.lastCommonRead !== null) lastCommonRead.value = page.lastCommonRead
        const ids = page.messages.map((message) => message.id)
        lastKnown = Math.max(lastKnown, page.lastGiven ?? 0, ...ids)
        if (page.messages.length) {
          if (atLatest.value) accept(page.messages)
          if (!document.hidden && atLatest.value) await markRead()
          void useRooms().refresh()
        }
      } catch (reason) {
        if (signal.aborted) return
        if (reason instanceof ApiError && [401, 403, 404].includes(reason.status)) {
          error.value = reason
          return
        }
        offline.value = true
        await sleep(backoff.next(), signal).catch(() => undefined)
      }
    }
  }

  async function loadOlder(): Promise<void> {
    const first = messages.value[0]
    if (!first || loadingOlder.value || !hasOlder.value) return
    const { signal } = controller
    loadingOlder.value = true
    try {
      const page = await services().api.history(token.value, {
        before: first.id,
        limit: PAGE,
        threadId: threadId.value,
      })
      if (signal.aborted) return
      hasOlder.value = page.messages.length >= PAGE
      accept(page.messages)
    } catch (reason) {
      useUi().toast(errorText(reason), 'error')
    } finally {
      loadingOlder.value = false
    }
  }

  /** Keeps memory bounded while the newest messages are on screen. */
  function trim(): void {
    if (atLatest.value && messages.value.length > MAX_IN_MEMORY) {
      messages.value = messages.value.slice(-MAX_IN_MEMORY / 2)
      hasOlder.value = true
    }
  }

  async function jumpTo(id: number): Promise<void> {
    if (messages.value.some((message) => message.id === id)) return
    const { signal } = controller
    const context = await services().api.context(token.value, id)
    if (signal.aborted) return
    atLatest.value = false
    hasOlder.value = true
    messages.value = mergeMessages([], context)
  }

  async function jumpToLatest(): Promise<void> {
    if (atLatest.value) return
    const { signal } = controller
    const page = await services().api.history(token.value, {
      limit: PAGE,
      threadId: threadId.value,
      includeLast: true,
    })
    if (signal.aborted) return
    atLatest.value = true
    messages.value = mergeMessages([], page.messages)
    hasOlder.value = page.messages.length >= PAGE
  }

  async function markRead(): Promise<void> {
    const current = room.value
    const last = messages.value.at(-1)
    if (!current || !last || document.hidden) return
    if (!current.unreadMessages && current.lastReadMessage >= last.id) return
    await services()
      .api.markRead(current.token, last.id)
      .catch(() => undefined)
    useRooms().patch(current.token, {
      unreadMessages: 0,
      unreadMention: false,
      unreadMentionDirect: false,
      lastReadMessage: last.id,
    })
  }

  async function deliver(item: OutboxItem): Promise<void> {
    const target = token.value
    const update = (state: OutboxState) => {
      outbox.value = outbox.value.map((entry) =>
        entry.referenceId === item.referenceId ? { ...entry, state } : entry,
      )
    }
    update('sending')
    try {
      const { referenceId, replyTo, threadId: thread } = item
      const message = await services().api.send(target, item.text, { referenceId, replyTo, threadId: thread })
      if (token.value !== target) return
      outbox.value = outbox.value.filter((entry) => entry.referenceId !== referenceId)
      if (message) accept([message])
    } catch (reason) {
      // A lost answer is never followed by an automatic resend: the message may have arrived.
      // If it did, the poll finds it by its reference id and removes this entry.
      update(reason instanceof ApiError && reason.status < 500 ? 'failed' : 'unconfirmed')
      if (!(reason instanceof NetworkError)) useUi().toast(errorText(reason), 'error')
    }
  }

  async function send(text: string, replyTo?: number): Promise<void> {
    if (!atLatest.value) await jumpToLatest()
    const item: OutboxItem = {
      referenceId: createReferenceId(),
      text,
      replyTo,
      threadId: threadId.value,
      timestamp: Date.now() / 1000,
      state: 'sending',
    }
    outbox.value = [...outbox.value, item]
    await deliver(item)
  }

  const discard = (referenceId: string) => {
    outbox.value = outbox.value.filter((item) => item.referenceId !== referenceId)
  }

  async function upload(file: Blob, name: string, voiceMessage = false): Promise<void> {
    const entry: Upload = { id: createReferenceId(), name, progress: 0, abort: new AbortController() }
    uploads.value = [...uploads.value, entry]
    try {
      await services().files.upload(file, name, {
        token: token.value,
        referenceId: entry.id,
        voiceMessage,
        signal: entry.abort.signal,
        onProgress: (progress) => {
          uploads.value = uploads.value.map((item) => (item.id === entry.id ? { ...item, progress } : item))
        },
      })
    } catch (reason) {
      if (reason instanceof DOMException && reason.name === 'AbortError') return
      const code = reason instanceof ApiError ? reason.message : ''
      const known = ['quota', 'too-large', 'forbidden', 'failed'].includes(code)
      const text = known ? t(`upload.${code}`) : errorText(reason)
      useUi().toast(text, 'error')
    } finally {
      uploads.value = uploads.value.filter((item) => item.id !== entry.id)
    }
  }

  async function react(message: ChatMessage, emoji: string): Promise<void> {
    const mine = message.reactionsSelf ?? []
    const on = !mine.includes(emoji)
    await services().api.setReaction(token.value, message.id, emoji, on)
    const count = Math.max(0, (message.reactions[emoji] ?? 0) + (on ? 1 : -1))
    const reactions: Record<string, number> = { ...message.reactions, [emoji]: count }
    if (!count) delete reactions[emoji]
    replace({
      ...message,
      reactions,
      reactionsSelf: on ? [...mine, emoji] : mine.filter((item) => item !== emoji),
    })
  }

  function replace(message: ChatMessage): void {
    messages.value = messages.value.map((item) => (item.id === message.id ? message : item))
  }

  async function edit(message: ChatMessage, text: string): Promise<void> {
    const event = await services().api.edit(token.value, message.id, text)
    if (event) accept([event])
  }

  async function remove(message: ChatMessage): Promise<void> {
    const event = await services().api.remove(token.value, message.id)
    if (event) accept([event])
  }

  /** Talk has no forward endpoint; its own client also sends the content as a new message. */
  async function forward(message: ChatMessage, target: string): Promise<void> {
    const text = message.message.replace(/\{([\w-]+)\}/g, (match, key: string) => {
      const object: RichObject | undefined = message.messageParameters[key]
      return object ? (key.startsWith('mention') ? `@${object.name}` : object.name) : match
    })
    await services().api.send(target, text, { referenceId: createReferenceId() })
  }

  return {
    token, threadId, messages, outbox, uploads, loading, loadingOlder, hasOlder, atLatest, error, offline,
    lastCommonRead, unreadFrom, room, busy,
    open, close, loadOlder, trim, jumpTo, jumpToLatest, markRead, send, deliver, discard, upload,
    react, edit, remove, forward,
  } // prettier-ignore
})
