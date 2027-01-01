import { Backoff, Emitter, type SignalingSettings, sleep } from '@nemux/shared'
import { ApiError, type TalkApi } from '@nemux/talk-api'
import {
  type PeerMessage,
  parseUser,
  type Signaling,
  type SignalingEvents,
  type SignalingUser,
} from './types'

const FLUSH_MS = 150

/** PHP based signaling: long polling to receive, batched POST requests to send. */
export class InternalSignaling extends Emitter<SignalingEvents> implements Signaling {
  readonly kind = 'internal' as const
  readonly mcu = false
  sessionId = ''
  users: SignalingUser[] = []
  private token = ''
  private poll: AbortController | null = null
  private outbox: PeerMessage[] = []
  private flushTimer: ReturnType<typeof setTimeout> | null = null
  private flushing = false

  constructor(
    private readonly api: TalkApi,
    readonly settings: SignalingSettings,
  ) {
    super()
  }

  async joinRoom(token: string, nextcloudSessionId: string): Promise<void> {
    this.poll?.abort()
    this.outbox = []
    this.token = token
    const changed = this.sessionId !== '' && this.sessionId !== nextcloudSessionId
    this.sessionId = nextcloudSessionId
    this.users = []
    if (changed) this.emit('sessionChanged', nextcloudSessionId)
    this.poll = new AbortController()
    void this.pull(token, this.poll.signal)
  }

  async leaveRoom(): Promise<void> {
    await this.flush()
    this.poll?.abort()
    this.poll = null
    this.token = ''
    this.sessionId = ''
    this.users = []
    this.emit('users', [])
    this.emit('state', 'idle')
  }

  close(): void {
    this.poll?.abort()
    if (this.flushTimer) clearTimeout(this.flushTimer)
    this.removeAll()
  }

  send(message: PeerMessage): void {
    if (!this.token) return
    this.outbox.push(message)
    this.flushTimer ??= setTimeout(() => void this.flush(), FLUSH_MS)
  }

  requestOffer(): void {}
  sendOffer(): void {}

  private async flush(): Promise<void> {
    if (this.flushTimer) clearTimeout(this.flushTimer)
    this.flushTimer = null
    if (this.flushing || !this.outbox.length || !this.token) return
    this.flushing = true
    const batch = this.outbox
    this.outbox = []
    try {
      await this.api.pushSignaling(
        this.token,
        batch.map((message) => ({ ev: 'message', fn: JSON.stringify(message), sessionId: this.sessionId })),
      )
    } catch {
      // Call peers repeat unanswered offers, so a lost batch must not be replayed out of order.
    } finally {
      this.flushing = false
      if (this.outbox.length) this.flushTimer ??= setTimeout(() => void this.flush(), FLUSH_MS)
    }
  }

  private async pull(token: string, signal: AbortSignal): Promise<void> {
    const backoff = new Backoff({ initialMs: 1000, maxMs: 30_000 })
    this.emit('state', 'connecting')
    while (!signal.aborted) {
      try {
        const messages = await this.api.pullSignaling(token, signal)
        if (signal.aborted) return
        if (backoff.attempts || !this.users.length) this.emit('state', 'connected')
        backoff.reset()
        for (const message of messages) this.handle(message)
      } catch (error) {
        if (signal.aborted) return
        if (error instanceof ApiError && error.status === 409) {
          this.emit('sessionLost', 'conflict')
          return
        }
        if (error instanceof ApiError && (error.status === 404 || error.status === 403)) {
          this.emit('sessionLost', 'removed')
          return
        }
        this.emit('state', 'reconnecting')
        await sleep(backoff.next(), signal).catch(() => undefined)
      }
    }
  }

  private handle(message: { type: string; data: unknown }): void {
    if (message.type === 'usersInRoom' && Array.isArray(message.data)) {
      this.users = message.data.map((user) => parseUser(user as Record<string, unknown>))
      this.emit('users', this.users)
    } else if (message.type === 'message') {
      const data = typeof message.data === 'string' ? safeParse(message.data) : message.data
      if (data && typeof data === 'object') this.emit('message', data as PeerMessage)
    }
  }
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}
