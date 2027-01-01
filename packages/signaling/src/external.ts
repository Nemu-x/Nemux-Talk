import { Backoff, Emitter, type SignalingSettings } from '@nemux/shared'
import type { TalkApi } from '@nemux/talk-api'
import {
  type PeerMessage,
  parseUser,
  type Signaling,
  type SignalingEvents,
  type SignalingUser,
} from './types'

interface ServerMessage {
  id?: string
  type: string
  [key: string]: unknown
}

/** The server drops clients that have not said hello after two seconds. */
const WELCOME_TIMEOUT_MS = 1000
const ROOM_JOIN_TIMEOUT_MS = 20_000

export function websocketUrl(server: string): string {
  return `${server.replace(/^http/, 'ws').replace(/\/+$/, '')}/spreed`
}

/** Client for the standalone signaling server (High Performance Backend). */
export class ExternalSignaling extends Emitter<SignalingEvents> implements Signaling {
  readonly kind = 'external' as const
  sessionId = ''
  private socket: WebSocket | null = null
  private features = new Set<string>()
  private resumeId = ''
  private connected = false
  private closed = false
  private nextId = 1
  private callbacks = new Map<string, (message: ServerMessage) => void>()
  private queue: ServerMessage[] = []
  private sessions = new Map<string, SignalingUser>()
  private room: { token: string; nextcloudSessionId: string } | null = null
  private joinWaiter: { resolve: () => void; reject: (error: Error) => void } | null = null
  private backoff = new Backoff({ initialMs: 1000, maxMs: 30_000 })
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private welcomeTimer: ReturnType<typeof setTimeout> | null = null
  private helloSent = false

  constructor(
    private readonly api: TalkApi,
    public settings: SignalingSettings,
    private readonly createSocket: (url: string) => WebSocket = (url) => new WebSocket(url),
  ) {
    super()
    this.connect()
  }

  get mcu(): boolean {
    return this.features.has('mcu')
  }

  get users(): SignalingUser[] {
    return [...this.sessions.values()]
  }

  async joinRoom(token: string, nextcloudSessionId: string): Promise<void> {
    this.joinWaiter?.reject(new Error('Superseded by another join'))
    // The server ignores a second join of the same room, and would go on with the old session
    // of Talk. Talk then reports nothing about the new one, so nobody would see this person.
    if (this.connected && this.room?.token === token && this.room.nextcloudSessionId !== nextcloudSessionId)
      this.transmit({ type: 'room', room: { roomid: '' } })
    this.room = { token, nextcloudSessionId }
    this.sessions.clear()
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('Signaling server did not answer')),
        ROOM_JOIN_TIMEOUT_MS,
      )
      const done = (action: () => void) => () => {
        clearTimeout(timer)
        this.joinWaiter = null
        action()
      }
      this.joinWaiter = { resolve: done(resolve), reject: (error) => done(() => reject(error))() }
      if (this.connected) this.sendRoom()
    })
  }

  async leaveRoom(): Promise<void> {
    this.room = null
    this.sessions.clear()
    if (this.connected) this.transmit({ type: 'room', room: { roomid: '' } })
    this.emit('users', [])
  }

  close(): void {
    this.closed = true
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer)
    if (this.welcomeTimer) clearTimeout(this.welcomeTimer)
    if (this.connected) this.transmit({ type: 'bye', bye: {} })
    this.socket?.close()
    this.socket = null
    this.removeAll()
  }

  send(message: PeerMessage): void {
    const recipient = { type: 'session', sessionid: message.to }
    this.transmit(
      message.type === 'control'
        ? { type: 'control', control: { recipient, data: message.payload } }
        : { type: 'message', message: { recipient, data: message } },
    )
  }

  requestOffer(sessionId: string, roomType: string): void {
    this.toSession(sessionId, { type: 'requestoffer', roomType })
  }

  sendOffer(sessionId: string, roomType: string): void {
    this.toSession(sessionId, { type: 'sendoffer', roomType })
  }

  private toSession(sessionid: string, data: object): void {
    this.transmit({ type: 'message', message: { recipient: { type: 'session', sessionid }, data } })
  }

  private transmit(message: ServerMessage, callback?: (reply: ServerMessage) => void): void {
    if (callback) {
      message.id = String(this.nextId++)
      this.callbacks.set(message.id, callback)
    }
    if (this.socket?.readyState === WebSocket.OPEN && (this.connected || message.type === 'hello')) {
      this.socket.send(JSON.stringify(message))
    } else if (message.type !== 'hello' && message.type !== 'room') {
      this.queue.push(message)
    }
  }

  private connect(): void {
    if (this.closed) return
    this.emit('state', this.backoff.attempts ? 'reconnecting' : 'connecting')
    this.helloSent = false
    const socket = this.createSocket(websocketUrl(this.settings.server))
    this.socket = socket
    socket.onopen = () => {
      // Servers announce their features in "welcome"; very old ones never send it.
      this.welcomeTimer = setTimeout(() => this.sendHello(), WELCOME_TIMEOUT_MS)
    }
    socket.onmessage = (event) => {
      if (socket !== this.socket) return
      let message: ServerMessage
      try {
        message = JSON.parse(String(event.data)) as ServerMessage
      } catch {
        return
      }
      this.handle(message)
    }
    socket.onclose = () => {
      if (socket === this.socket) this.scheduleReconnect()
    }
  }

  private scheduleReconnect(): void {
    this.connected = false
    this.callbacks.clear()
    if (this.welcomeTimer) clearTimeout(this.welcomeTimer)
    this.socket = null
    if (this.closed || this.reconnectTimer) return
    this.emit('state', this.backoff.attempts >= 5 ? 'failed' : 'reconnecting')
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      this.connect()
    }, this.backoff.next())
  }

  private sendHello(): void {
    if (this.helloSent) return
    this.helloSent = true
    if (this.welcomeTimer) clearTimeout(this.welcomeTimer)
    if (this.resumeId) {
      this.transmit({ type: 'hello', hello: { version: '1.0', resumeid: this.resumeId } }, (reply) =>
        this.onHello(reply),
      )
      return
    }
    const version = this.features.has('hello-v2') && this.settings.helloAuthParams?.['2.0'] ? '2.0' : '1.0'
    const url = new URL(
      `${this.api.http.root}/ocs/v2.php/apps/spreed/api/v3/signaling/backend`,
      location.origin,
    )
    this.transmit(
      {
        type: 'hello',
        hello: { version, auth: { url: url.href, params: this.settings.helloAuthParams?.[version] } },
      },
      (reply) => this.onHello(reply),
    )
  }

  private onHello(reply: ServerMessage): void {
    if (reply.type !== 'hello') {
      if (this.resumeId) {
        this.resumeId = ''
        this.helloSent = false
        this.sendHello()
        return
      }
      // Tickets are short lived, so fetch new ones before trying again.
      void this.refreshSettings().finally(() => this.socket?.close())
      return
    }
    const hello = reply.hello as { sessionid: string; resumeid: string; server?: { features?: string[] } }
    const resumed = this.resumeId !== '' && hello.sessionid === this.sessionId
    const hadSession = this.sessionId !== ''
    this.sessionId = hello.sessionid
    this.resumeId = hello.resumeid
    this.features = new Set(hello.server?.features ?? this.features)
    this.connected = true
    this.backoff.reset()
    this.emit('state', 'connected')
    if (!resumed) {
      this.sessions.clear()
      this.queue = []
      if (hadSession) this.emit('sessionChanged', this.sessionId)
      if (this.room) this.sendRoom()
    }
    const pending = this.queue
    this.queue = []
    pending.forEach((message) => this.transmit(message))
  }

  private async refreshSettings(): Promise<void> {
    try {
      this.settings = await this.api.signalingSettings(this.room?.token)
    } catch {
      // The reconnect loop tries again with the previous settings.
    }
  }

  private sendRoom(): void {
    if (!this.room) return
    const { token, nextcloudSessionId } = this.room
    this.transmit({ type: 'room', room: { roomid: token, sessionid: nextcloudSessionId } }, (reply) => {
      if (this.room?.token !== token) return
      const { code } = (reply.error as { code?: string } | undefined) ?? {}
      if (reply.type === 'error' && code !== 'already_joined') {
        this.joinWaiter?.reject(new Error('Signaling server refused the conversation'))
        this.emit('sessionLost', 'removed')
      } else {
        this.joinWaiter?.resolve()
      }
    })
  }

  private handle(message: ServerMessage): void {
    const callback = message.id ? this.callbacks.get(message.id) : undefined
    if (typeof callback === 'function' && message.id) {
      this.callbacks.delete(message.id)
      callback(message)
      return
    }
    switch (message.type) {
      case 'welcome': {
        const welcome = message.welcome as { features?: string[] } | undefined
        this.features = new Set(welcome?.features ?? [])
        this.sendHello()
        break
      }
      case 'message': {
        const body = message.message as { sender?: { sessionid?: string }; data?: PeerMessage }
        if (body.data) this.emit('message', { ...body.data, from: body.sender?.sessionid })
        break
      }
      case 'control': {
        const body = message.control as { sender?: { sessionid?: string }; data?: unknown }
        this.emit('message', { type: 'control', from: body.sender?.sessionid, payload: body.data })
        break
      }
      case 'event':
        this.handleEvent(message.event as Record<string, unknown>)
        break
      case 'error':
        if ((message.error as { code?: string })?.code === 'token_expired') {
          this.resumeId = ''
          void this.refreshSettings().finally(() => this.socket?.close())
        }
        break
    }
  }

  private handleEvent(event: Record<string, unknown>): void {
    const target = `${String(event.target)}/${String(event.type)}`
    switch (target) {
      case 'room/join':
        for (const raw of (event.join as Record<string, unknown>[]) ?? []) {
          const user = parseUser(raw)
          const details = raw.user as { displayname?: string } | undefined
          user.displayName ||= details?.displayname ?? ''
          user.inCall = this.sessions.get(user.sessionId)?.inCall ?? 0
          this.sessions.set(user.sessionId, user)
        }
        this.emit('users', this.users)
        break
      case 'room/leave':
        for (const id of (event.leave as string[]) ?? []) this.sessions.delete(id)
        this.emit('users', this.users)
        break
      case 'room/message': {
        const body = event.message as { roomid: string; data?: { type?: string } }
        if (body.data?.type === 'chat') this.emit('chatChanged', body.roomid)
        break
      }
      case 'participants/update': {
        const update = event.update as { roomid?: string; all?: boolean; incall?: number; users?: unknown[] }
        if (this.room && update.roomid && update.roomid !== this.room.token) break
        if (update.all) {
          if (update.incall === 0) {
            this.sessions.forEach((user) => (user.inCall = 0))
            this.emit('callEnded', undefined)
          }
        } else {
          for (const raw of (update.users ?? []) as Record<string, unknown>[]) {
            const user = parseUser(raw)
            if (!user.sessionId) continue
            const known = this.sessions.get(user.sessionId)
            user.displayName ||= known?.displayName ?? ''
            user.userId ??= known?.userId ?? null
            this.sessions.set(user.sessionId, user)
          }
        }
        this.emit('users', this.users)
        this.emit('roomsChanged', undefined)
        break
      }
      default:
        if (event.target !== 'roomlist') break
        if (event.type === 'disinvite') {
          const roomid = (event.disinvite as { roomid?: string })?.roomid
          if (this.room && roomid === this.room.token) this.emit('sessionLost', 'removed')
        }
        this.emit('roomsChanged', undefined)
    }
  }
}
