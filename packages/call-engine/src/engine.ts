import { CallFlag, Emitter, type IceServer } from '@nemux/shared'
import type { PeerMessage, Signaling, SignalingUser } from '@nemux/signaling'
import { type CallStatus, type EndReason, statusOf } from './lifecycle'
import {
  captureTrack,
  classifyMediaError,
  type DevicePreferences,
  MediaError,
  screenShareSupported,
  SpeechDetector,
} from './media'
import { Peer, type PeerKind, type PeerStats } from './peer'

const RETRY_MS = 10_000
const DISCONNECT_GRACE_MS = 5000
const MAX_RESTARTS = 5
/** Own media that never gets through to the High Performance Backend makes the call mute. */
const PUBLISH_TIMEOUT_MS = 20_000
/** Talk pushes calls for 45 seconds; nobody answers much later. */
const RING_TIMEOUT_MS = 60_000
/** A client that reconnects leaves and joins again within this time. */
const LEFT_GRACE_MS = 2000
const LEFT_CHECKS = 15
const WATCH_MS = 3000
/** Checks in a row without any sound before the connection counts as dead. */
const SILENT_CHECKS = 4
const MAX_REPAIRS = 3
const STATE_REPEAT_MS = [0, 1000, 3000, 7000, 15_000]

export interface CallParticipant {
  sessionId: string
  nextcloudSessionId: string
  userId: string | null
  name: string
  connection: RTCPeerConnectionState | 'no-media'
  audio: boolean
  video: boolean
  speaking: boolean
  handRaised: boolean
  /** Muted for the local listener only. */
  locallyMuted: boolean
  stream: MediaStream | null
  screen: MediaStream | null
}

export interface LocalMedia {
  audio: boolean
  video: boolean
  screen: boolean
  speaking: boolean
  stream: MediaStream
  screenStream: MediaStream | null
}

export interface CallEvents {
  participants: CallParticipant[]
  local: LocalMedia
  status: CallStatus
  mediaError: MediaError
  forceMuted: void
  ended: EndReason
  /** Somebody else came or went while this side stayed. */
  joined: CallParticipant
  departed: CallParticipant
}

export type ConnectionStats = PeerStats & { direction: 'send' | 'receive' }

/** Call endpoints of the Talk API, injected so that the engine is testable without HTTP. */
export interface CallBackend {
  joinCall(token: string, flags: number, silent: boolean, recordingConsent: boolean): Promise<void>
  updateCallFlags(token: string, flags: number): Promise<void>
  leaveCall(token: string, all: boolean): Promise<void>
  /** User ids of everybody who is in the call according to the server. */
  inCall(token: string): Promise<(string | null)[]>
  /** Creates the session in the conversation again after the server has dropped it. */
  renewSession(token: string): Promise<void>
}

export interface JoinOptions {
  audio: boolean
  video: boolean
  silent?: boolean
  recordingConsent?: boolean
  /** One-to-one: the call is over when the other person has left. Holds the own user id. */
  direct?: string
  /** This side started the call, so it rings at the other one. */
  outgoing?: boolean
  /** What the conversation allows this person to send. */
  may?: { audio: boolean; video: boolean }
}

const hasStreams = (flags: number) => (flags & (CallFlag.WithAudio | CallFlag.WithVideo)) !== 0
const key = (sessionId: string, kind: PeerKind) => `${kind}:${sessionId}`

/**
 * Call engine that speaks the signaling protocol of Nextcloud Talk, both peer to peer
 * (internal signaling) and through the High Performance Backend.
 */
export class CallEngine extends Emitter<CallEvents> {
  status: CallStatus = 'idle'
  token = ''
  devices: DevicePreferences = {}
  relayOnly = false
  private peers = new Map<string, Peer>()
  private participants = new Map<string, CallParticipant>()
  private retries = new Map<string, ReturnType<typeof setInterval>>()
  private restarts = new Map<string, number>()
  private timers = new Set<ReturnType<typeof setTimeout>>()
  private audioTrack: MediaStreamTrack | null = null
  private videoTrack: MediaStreamTrack | null = null
  private screenTrack: MediaStreamTrack | null = null
  private screenStream: MediaStream | null = null
  private localStream = new MediaStream()
  private speaking = false
  private flags = 0
  private joinOptions: JoinOptions = { audio: true, video: false }
  private speech = new SpeechDetector()
  private unsubscribe: (() => void)[] = []
  private online = true
  private met = false
  private established = false
  /** The server has listed this session as part of the call. */
  private listed = false
  private leaving: object | null = null
  private repairs = 0
  private absent = 0
  private rejoining = false
  /** Who was there before an own reconnect, so that nobody seems to come again. */
  private before = new Set<string>()
  private watchdog: ReturnType<typeof setInterval> | undefined
  private ringTimer: ReturnType<typeof setTimeout> | undefined
  private traffic = new Map<Peer, { received: number; sent: number; silent: number; unsent: number }>()
  /** Serialises handling per peer: an answer must not overtake the offer before it. */
  private chains = new Map<string, Promise<void>>()

  constructor(
    private readonly signaling: Signaling,
    private readonly backend: CallBackend,
    private readonly nick: string,
  ) {
    super()
  }

  get active(): boolean {
    return this.status !== 'idle'
  }

  get local(): LocalMedia {
    return {
      audio: this.audioTrack?.enabled ?? false,
      video: this.videoTrack?.enabled ?? false,
      screen: this.screenTrack !== null,
      speaking: this.speaking,
      stream: this.localStream,
      screenStream: this.screenStream,
    }
  }

  async join(token: string, options: JoinOptions): Promise<void> {
    if (this.active) throw new Error('Already in a call')
    this.token = token
    this.joinOptions = options
    this.setStatus('joining')
    this.unsubscribe = [
      this.signaling.on('users', (users) => this.reconcile(users)),
      this.signaling.on('message', (message) => this.receive(message)),
      this.signaling.on('callEnded', () => void this.finish('ended')),
      this.signaling.on('sessionLost', (reason) => {
        // After a long interruption the server has dropped the session, and a new one helps.
        // A conflict means that another window has taken over.
        void (reason === 'conflict' ? this.finish('lost') : this.rejoin())
      }),
      this.signaling.on('sessionChanged', () => void this.rejoin()),
      this.signaling.on('state', (state) => {
        if (state === 'reconnecting' || state === 'failed') this.online = false
        else if (state === 'connected') this.online = true
        this.updateStatus()
      }),
    ]
    this.online = true
    this.met = this.established = this.listed = false
    this.repairs = this.absent = 0
    this.before.clear()
    try {
      // A missing camera or microphone is not a reason to refuse the call.
      if (options.audio) await this.capture('audio').catch((error) => this.reportMedia(error))
      if (options.video) await this.capture('video').catch((error) => this.reportMedia(error))
      this.flags = this.currentFlags()
      await this.enterCall(options.silent ?? false)
      if (this.token !== token) {
        // Hung up while the server was still answering.
        await this.backend.leaveCall(token, false).catch(() => undefined)
        return
      }
      if (options.direct && options.outgoing)
        this.ringTimer = setTimeout(() => {
          if (!this.met) void this.finish('timeout')
        }, RING_TIMEOUT_MS)
      this.watchdog = setInterval(() => void this.watch(), WATCH_MS)
      this.setStatus(this.derive())
      this.reconcile(this.signaling.users)
    } catch (error) {
      if (this.token !== token) return
      this.cleanup()
      throw error
    }
  }

  /**
   * The server forgets the session of a window that slept for a while, or when the same
   * conversation is opened elsewhere in this browser, and then answers with "not found".
   */
  private async enterCall(silent: boolean): Promise<void> {
    const { token } = this
    const join = () =>
      this.backend.joinCall(token, this.flags, silent, this.joinOptions.recordingConsent ?? false)
    try {
      await join()
    } catch (error) {
      if ((error as { status?: number }).status !== 404 || this.token !== token) throw error
      await this.backend.renewSession(token)
      if (this.token === token) await join()
    }
  }

  async leave(forAll = false): Promise<void> {
    if (!this.active) return
    const token = this.token
    this.cleanup()
    this.emit('ended', 'left')
    await this.backend.leaveCall(token, forAll).catch((error: { status?: number }) => {
      // The server has ended it already.
      if (error.status !== 404) throw error
    })
  }

  async setAudio(on: boolean): Promise<void> {
    if (!this.audioTrack) {
      if (!on) return
      await this.addMedia('audio')
    } else {
      this.audioTrack.enabled = on
    }
    if (!on) this.setSpeaking(false)
    this.broadcastState()
    this.emitLocal()
  }

  /** Stops the camera completely when turned off so that its indicator light goes out. */
  async setVideo(on: boolean): Promise<void> {
    if (on === Boolean(this.videoTrack)) return
    if (on) {
      await this.addMedia('video')
    } else {
      await this.swap('video', null)
    }
    this.broadcastState()
    this.emitLocal()
  }

  async switchDevice(kind: 'audio' | 'video', preferences: DevicePreferences): Promise<void> {
    this.devices = { ...this.devices, ...preferences }
    if (!(kind === 'audio' ? this.audioTrack : this.videoTrack)) return
    const enabled = kind === 'audio' ? (this.audioTrack?.enabled ?? true) : true
    // Phones cannot open two cameras at once, so the old one has to go first.
    if (kind === 'video') this.videoTrack?.stop()
    const track = await captureTrack(kind, this.devices)
    track.enabled = enabled
    await this.swap(kind, track)
    this.emitLocal()
  }

  async flipCamera(): Promise<void> {
    const facingMode = this.devices.facingMode === 'environment' ? 'user' : 'environment'
    await this.switchDevice('video', { facingMode })
  }

  async startScreen(): Promise<void> {
    if (this.screenTrack) return
    if (!screenShareSupported()) throw new MediaError('unsupported', 'screen')
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { max: 15 } },
        audio: false,
      })
    } catch (error) {
      throw new MediaError(classifyMediaError(error), 'screen')
    }
    const track = stream.getVideoTracks()[0]
    if (!track) throw new MediaError('not-found', 'screen')
    this.screenTrack = track
    this.screenStream = stream
    track.onended = () => this.stopScreen()
    if (this.signaling.mcu) this.publishScreen()
    for (const participant of this.participants.values()) this.offerScreen(participant.sessionId)
    this.emitLocal()
  }

  stopScreen(): void {
    if (!this.screenTrack) return
    this.screenTrack.onended = null
    this.screenTrack.stop()
    this.screenTrack = null
    this.screenStream = null
    for (const participant of this.participants.values()) {
      this.signaling.send({ type: 'unshareScreen', to: participant.sessionId, roomType: 'screen' })
      this.dropPeer(key(`out:${participant.sessionId}`, 'screen'))
    }
    this.dropPeer(key(this.signaling.sessionId, 'screen'))
    this.emitLocal()
  }

  raiseHand(state: boolean): void {
    for (const { sessionId } of this.participants.values()) {
      this.signaling.send({
        type: 'raiseHand',
        to: sessionId,
        roomType: 'video',
        payload: { state, timestamp: Date.now() },
      })
    }
  }

  muteLocally(sessionId: string, muted: boolean): void {
    this.patch(sessionId, { locallyMuted: muted })
  }

  /** Statistics of every open connection for the diagnostics. Holds no addresses. */
  stats(): Promise<ConnectionStats[]> {
    return Promise.all(
      [...this.peers.values()].map(async (peer) => ({
        direction: peer.id === this.signaling.sessionId ? ('send' as const) : ('receive' as const),
        ...(await peer.stats()),
      })),
    )
  }

  /**
   * A connection can be up and still carry no sound, for example when the other side has
   * replaced its stream. Nothing reports that, so the received and sent bytes are watched.
   */
  private async watch(): Promise<void> {
    if (this.rejoining) return
    if (this.status !== 'connected') return this.checkVanished()
    this.absent = 0
    const own = this.signaling.sessionId
    for (const [id, peer] of [...this.peers]) {
      if (peer.kind !== 'video' || peer.pc.connectionState !== 'connected') continue
      const stats = await peer.stats().catch(() => null)
      if (!stats || this.peers.get(id) !== peer) continue
      const before = this.traffic.get(peer)
      const now = { received: stats.audio.received, sent: stats.audio.sent, silent: 0, unsent: 0 }
      this.traffic.set(peer, now)
      if (!before) continue
      const receives = peer.id !== own && this.participants.get(peer.id)?.audio
      const sends = (peer.id === own || !this.signaling.mcu) && this.audioTrack?.enabled
      if (receives && now.received === before.received) now.silent = before.silent + 1
      if (sends && now.sent === before.sent) now.unsent = before.unsent + 1
      if (now.silent < SILENT_CHECKS && now.unsent < SILENT_CHECKS) continue
      if (this.repairs >= MAX_REPAIRS) continue
      this.repairs++
      if (now.unsent >= SILENT_CHECKS || !this.signaling.mcu) return this.rejoin()
      this.recover(id, peer)
    }
  }

  /**
   * The other browser can vanish without a word. Talk keeps showing that person for more than
   * a minute, but knows earlier that nobody is there. Somebody who reconnects is away for a
   * moment as well, so it is asked twice.
   */
  private async checkVanished(): Promise<void> {
    const { token } = this
    const { direct } = this.joinOptions
    if (!direct || !this.met || this.leaving) return
    const users = await this.backend.inCall(token).catch(() => null)
    if (this.token !== token || this.leaving || this.rejoining || !users) return
    this.absent = users.some((user) => user !== direct) ? 0 : this.absent + 1
    if (this.absent >= 2) await this.finish('ended')
  }

  // --- local media

  private currentFlags(): number {
    return (
      CallFlag.InCall |
      (this.audioTrack ? CallFlag.WithAudio : 0) |
      (this.videoTrack ? CallFlag.WithVideo : 0)
    )
  }

  private async capture(kind: 'audio' | 'video'): Promise<void> {
    const track = await captureTrack(kind, this.devices)
    if (!this.active) {
      track.stop()
      return
    }
    await this.swap(kind, track)
    this.emitLocal()
  }

  private async addMedia(kind: 'audio' | 'video'): Promise<void> {
    const before = this.flags
    await this.capture(kind)
    this.flags = this.currentFlags()
    if (hasStreams(before)) {
      await this.backend.updateCallFlags(this.token, this.flags)
    } else {
      // Other Talk clients decide only once, when somebody joins, whether to expect media.
      // Somebody who joined without any therefore has to join again to be heard.
      await this.rejoin()
    }
  }

  private async swap(kind: 'audio' | 'video', track: MediaStreamTrack | null): Promise<void> {
    const old = kind === 'audio' ? this.audioTrack : this.videoTrack
    if (kind === 'audio') this.audioTrack = track
    else this.videoTrack = track
    await Promise.all(
      [...this.peers.values()]
        .filter((peer) => peer.kind === 'video')
        .map((peer) => peer.replaceTrack(kind, track).catch(() => undefined)),
    )
    if (old && old !== track) old.stop()
    this.localStream = new MediaStream([this.audioTrack, this.videoTrack].filter((item) => item !== null))
    if (track) {
      track.onended = () => {
        // The device was unplugged or the permission was withdrawn.
        this.emit('mediaError', new MediaError('in-use', kind))
        void this.swap(kind, null).then(() => {
          this.broadcastState()
          this.emitLocal()
        })
      }
    }
    if (kind === 'audio') {
      if (track) this.speech.start(track, (speaking) => this.setSpeaking(speaking))
      else this.speech.stop()
    }
  }

  private setSpeaking(speaking: boolean): void {
    if (this.speaking === speaking) return
    this.speaking = speaking
    this.sendStatus(speaking ? 'speaking' : 'stoppedSpeaking')
    this.emitLocal()
  }

  private reportMedia(error: unknown): void {
    this.emit('mediaError', error instanceof MediaError ? error : new MediaError('failed', 'audio'))
  }

  // --- participants

  private reconcile(users: SignalingUser[]): void {
    if (!this.active || this.status === 'joining' || this.rejoining) return
    const own = this.signaling.sessionId
    const present = new Map(
      users
        .filter((user) => user.inCall && user.sessionId !== own && !user.internal)
        .map((u) => [u.sessionId, u]),
    )
    const self = users.find((user) => user.sessionId === own)
    if (self?.inCall) this.listed = true
    else if (self && this.listed && !this.rejoining) {
      // A moderator has removed this person from the call, or the server ended it. The news of
      // an own reconnect can arrive late, so it has to stay true for a moment.
      this.listed = false
      this.later(LEFT_GRACE_MS, () => {
        const now = this.signaling.users.find((user) => user.sessionId === this.signaling.sessionId)
        if (now && !now.inCall && !this.rejoining) void this.finish('ended')
      })
    }
    for (const sessionId of [...this.participants.keys()]) {
      if (present.has(sessionId)) continue
      const gone = this.participants.get(sessionId)!
      this.removeParticipant(sessionId)
      this.emit('departed', gone)
    }
    if (present.size) this.met = true
    if (this.signaling.mcu && present.size && hasStreams(this.flags)) this.publish()
    for (const user of present.values()) {
      const known = this.participants.get(user.sessionId)
      const media = hasStreams(user.inCall)
      if (!known) {
        const person: CallParticipant = {
          sessionId: user.sessionId,
          nextcloudSessionId: user.nextcloudSessionId,
          userId: user.userId,
          name: user.displayName,
          connection: media ? 'new' : 'no-media',
          audio: (user.inCall & CallFlag.WithAudio) !== 0,
          video: (user.inCall & CallFlag.WithVideo) !== 0,
          speaking: false,
          handRaised: false,
          locallyMuted: false,
          stream: null,
          screen: null,
        }
        this.participants.set(user.sessionId, person)
        this.absent = 0
        if (!this.before.has(user.sessionId)) this.emit('joined', person)
        this.connectTo(user)
        this.repeatState(user.sessionId)
        if (this.screenTrack) this.offerScreen(user.sessionId)
      } else if (media && known.connection === 'no-media') {
        known.connection = 'new'
        this.connectTo(user)
      }
    }
    if (present.size) this.before.clear()
    this.updateStatus()
    this.emitParticipants()
    this.checkDeparture()
  }

  /**
   * One-to-one only: when the other person is gone, the server decides whether the call is
   * over. Somebody who reconnects leaves and joins again, so it is asked after a moment.
   */
  private checkDeparture(): void {
    const { direct, outgoing } = this.joinOptions
    const alone = ![...this.participants.values()].some((person) => person.userId !== direct)
    if (!direct || !alone || (outgoing && !this.met)) {
      this.leaving = null
      return
    }
    if (!this.leaving) void this.confirmDeparture((this.leaving = {}))
  }

  private async confirmDeparture(check: object): Promise<void> {
    const { token } = this
    for (let attempt = 0; attempt < LEFT_CHECKS; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, LEFT_GRACE_MS))
      if (this.leaving !== check || this.token !== token) return
      const others = await this.backend.inCall(token).then(
        (users) => users.filter((user) => user !== this.joinOptions.direct).length,
        // Without an answer nothing is known, so the call goes on for now.
        (error: { status?: number }) => (error.status === 404 ? 0 : null),
      )
      if (this.leaving !== check || this.token !== token) return
      if (others === 0) return this.finish('ended')
    }
    await this.finish('lost')
  }

  private connectTo(user: SignalingUser): void {
    const id = key(user.sessionId, 'video')
    if (this.peers.has(id)) return
    const remoteMedia = hasStreams(user.inCall)
    if (this.signaling.mcu) {
      if (!remoteMedia) return
      this.signaling.requestOffer(user.sessionId, 'video')
      this.retry(id, () => this.signaling.requestOffer(user.sessionId, 'video'))
      return
    }
    if (!hasStreams(this.flags)) return // The side that has media calls.
    const call = () => {
      this.dropPeer(id, false)
      void this.createPeer(user.sessionId, 'video')
        .start()
        .catch(() => undefined)
    }
    // Larger session ids call smaller ones, so both sides do not call each other.
    if (!remoteMedia || user.sessionId < this.signaling.sessionId) call()
    this.retry(id, call)
  }

  private publish(): void {
    const own = this.signaling.sessionId
    const id = key(own, 'video')
    if (this.peers.has(id)) return
    const peer = this.createPeer(own, 'video', { publisher: true })
    void peer.start().catch(() => undefined)
    // A second offer would meet the half finished connection of the first one in the backend.
    // Leaving and joining again clears it, and makes the others ask for the new stream.
    this.later(PUBLISH_TIMEOUT_MS, () => {
      if (this.peers.get(id) === peer && peer.pc.connectionState !== 'connected') this.recover(id, peer)
    })
  }

  private publishScreen(): void {
    const own = this.signaling.sessionId
    this.dropPeer(key(own, 'screen'))
    void this.createPeer(own, 'screen', { publisher: true, broadcaster: own })
      .start()
      .catch(() => undefined)
  }

  private offerScreen(sessionId: string): void {
    if (this.signaling.mcu) {
      this.signaling.sendOffer(sessionId, 'screen')
      return
    }
    // Sharing and watching at the same time needs two connections with the same participant.
    const id = key(`out:${sessionId}`, 'screen')
    this.dropPeer(id)
    void this.createPeer(sessionId, 'screen', { publisher: true, broadcaster: this.signaling.sessionId, id })
      .start()
      .catch(() => undefined)
  }

  private createPeer(
    sessionId: string,
    kind: PeerKind,
    options: {
      publisher?: boolean
      receiverOnly?: boolean
      broadcaster?: string
      sid?: string
      id?: string
    } = {},
  ): Peer {
    const id = options.id ?? key(sessionId, kind)
    const peer = new Peer({
      id: sessionId,
      sid: options.sid,
      kind,
      iceServers: iceServers(this.signaling.settings),
      relayOnly: this.relayOnly,
      nick: this.nick,
      broadcaster: options.broadcaster,
      receive: !options.publisher,
      may: this.joinOptions.may ?? { audio: true, video: true },
      send: options.receiverOnly
        ? null
        : kind === 'screen'
          ? { audio: null, video: this.screenTrack }
          : { audio: this.audioTrack, video: this.videoTrack },
    })
    this.peers.set(id, peer)
    peer.on('signal', (message) => this.signaling.send(message))
    peer.on('state', (state) => this.peerState(id, peer, state))
    if (!options.publisher) {
      peer.on('stream', (stream) => {
        // A new object makes the change visible to shallow watchers.
        const view = new MediaStream(stream.getTracks())
        this.patch(sessionId, kind === 'screen' ? { screen: view } : { stream: view })
      })
      peer.on('status', (status) => this.receiveStatus(sessionId, status))
    }
    return peer
  }

  private peerState(id: string, peer: Peer, state: RTCPeerConnectionState): void {
    if (this.peers.get(id) !== peer) return
    if (state === 'connected') {
      this.restarts.delete(id)
      this.clearRetry(id)
      if (peer.kind === 'video') this.broadcastState()
    }
    if (peer.kind === 'video' && peer.id !== this.signaling.sessionId)
      this.patch(peer.id, { connection: state })
    if (state === 'disconnected') {
      this.later(DISCONNECT_GRACE_MS, () => {
        if (this.peers.get(id) === peer && peer.pc.connectionState === 'disconnected') this.recover(id, peer)
      })
    } else if (state === 'failed') {
      this.recover(id, peer)
    }
    this.updateStatus()
  }

  private recover(id: string, peer: Peer): void {
    const count = (this.restarts.get(id) ?? 0) + 1
    this.restarts.set(id, count)
    if (count > MAX_RESTARTS) {
      this.updateStatus()
      return
    }
    if (this.signaling.mcu) {
      this.dropPeer(id)
      if (peer.id === this.signaling.sessionId) {
        if (peer.kind === 'screen') this.publishScreen()
        else void this.rejoin()
      } else if (peer.kind === 'video') {
        this.signaling.requestOffer(peer.id, 'video')
        this.retry(id, () => this.signaling.requestOffer(peer.id, 'video'))
      }
    } else if (peer.pc.localDescription?.type === 'offer' && peer.pc.signalingState === 'stable') {
      // Only the side that made the offer restarts, otherwise both offers would collide.
      void peer.start(true).catch(() => undefined)
    }
  }

  private removeParticipant(sessionId: string): void {
    this.participants.delete(sessionId)
    this.chains.delete(sessionId)
    for (const id of [key(sessionId, 'video'), key(sessionId, 'screen'), key(`out:${sessionId}`, 'screen')]) {
      this.dropPeer(id)
    }
  }

  private dropPeer(id: string, clearRetry = true): void {
    if (clearRetry) this.clearRetry(id)
    const peer = this.peers.get(id)
    if (!peer) return
    this.traffic.delete(peer)
    peer.close()
    this.peers.delete(id)
  }

  // --- messages

  private receive(message: PeerMessage): void {
    const from = message.from
    if (!this.active || !from) return
    switch (message.type) {
      case 'offer':
      case 'answer':
      case 'candidate':
      case 'endOfCandidates': {
        const previous = this.chains.get(from) ?? Promise.resolve()
        const next = previous.then(() => this.negotiate(from, message)).catch(() => undefined)
        this.chains.set(from, next)
        break
      }
      case 'mute':
      case 'unmute': {
        const name = (message.payload as { name?: string } | undefined)?.name
        const on = message.type === 'unmute'
        this.patch(from, name === 'video' ? { video: on } : { audio: on, ...(on ? {} : { speaking: false }) })
        break
      }
      case 'nickChanged': {
        const name = (message.payload as { name?: unknown } | undefined)?.name
        if (typeof name === 'string' && name) this.patch(from, { name })
        break
      }
      case 'raiseHand': {
        const payload = message.payload as { state?: boolean } | boolean | undefined
        this.patch(from, {
          handRaised: typeof payload === 'object' ? payload.state === true : payload === true,
        })
        break
      }
      case 'unshareScreen':
        this.dropPeer(key(from, 'screen'))
        this.patch(from, { screen: null })
        break
      case 'control': {
        const payload = message.payload as { action?: string; peerId?: string } | undefined
        if (
          payload?.action === 'forceMute' &&
          payload.peerId === this.signaling.sessionId &&
          this.audioTrack?.enabled
        ) {
          void this.setAudio(false)
          this.emit('forceMuted', undefined)
        }
        break
      }
    }
  }

  private async negotiate(from: string, message: PeerMessage): Promise<void> {
    if (!this.active) return
    const kind: PeerKind = message.roomType === 'screen' ? 'screen' : 'video'
    const id = key(from, kind)
    const outgoing = this.peers.get(key(`out:${from}`, 'screen'))
    if (kind === 'screen' && outgoing && outgoing.sid === message.sid) {
      await outgoing.handle(message)
      return
    }
    let peer = this.peers.get(id)
    if (message.type === 'offer') {
      if (from !== this.signaling.sessionId && !this.participants.has(from)) return
      if (!peer || peer.sid !== message.sid) {
        this.dropPeer(id)
        peer = this.createPeer(from, kind, {
          sid: message.sid,
          receiverOnly: this.signaling.mcu || kind === 'screen',
        })
      }
      this.clearRetry(id)
    } else if (!peer || (!this.signaling.mcu && message.sid && message.sid !== peer.sid)) {
      return
    }
    if (message.type === 'answer') this.clearRetry(id)
    await peer.handle(message)
    if (peer.nick && !this.participants.get(from)?.name) this.patch(from, { name: peer.nick })
  }

  private receiveStatus(sessionId: string, status: { type: string; payload?: unknown }): void {
    const patches: Record<string, Partial<CallParticipant>> = {
      audioOn: { audio: true },
      audioOff: { audio: false, speaking: false },
      videoOn: { video: true },
      videoOff: { video: false },
      speaking: { speaking: true },
      stoppedSpeaking: { speaking: false },
    }
    const patch = patches[status.type]
    if (patch) this.patch(sessionId, patch)
    if (status.type === 'nickChanged') {
      const payload = status.payload as string | { name?: string } | undefined
      const name = typeof payload === 'string' ? payload : payload?.name
      if (name) this.patch(sessionId, { name })
    }
  }

  private sendStatus(type: string, payload?: unknown): void {
    if (this.signaling.mcu) {
      // The SFU distributes the data channel of the publisher to all subscribers.
      this.peers.get(key(this.signaling.sessionId, 'video'))?.sendStatus(type, payload)
      return
    }
    for (const peer of this.peers.values()) if (peer.kind === 'video') peer.sendStatus(type, payload)
  }

  private broadcastState(): void {
    const { audio, video } = this.local
    this.sendStatus(audio ? 'audioOn' : 'audioOff')
    this.sendStatus(video ? 'videoOn' : 'videoOff')
    for (const { sessionId } of this.participants.values()) this.sendStateTo(sessionId)
  }

  private sendStateTo(sessionId: string): void {
    const { audio, video } = this.local
    const send = (type: string, payload: object) =>
      this.signaling.send({ type, to: sessionId, roomType: 'video', payload })
    send(audio ? 'unmute' : 'mute', { name: 'audio' })
    send(video ? 'unmute' : 'mute', { name: 'video' })
    send('nickChanged', { name: this.nick })
  }

  /** There is no signal for "the other side is ready", so the state is repeated for a while. */
  private repeatState(sessionId: string): void {
    for (const delay of STATE_REPEAT_MS) {
      this.later(delay, () => {
        if (this.participants.has(sessionId)) this.sendStateTo(sessionId)
      })
    }
  }

  // --- lifecycle

  private async rejoin(): Promise<void> {
    if (!this.active || this.status === 'joining' || this.rejoining) return
    this.rejoining = true
    const { token } = this
    const restarts = new Map(this.restarts)
    this.before = new Set(this.participants.keys())
    this.closeConnections()
    this.restarts = restarts
    this.setStatus('reconnecting')
    try {
      await this.backend.leaveCall(token, false).catch(() => undefined)
      if (this.token !== token) return
      this.flags = this.currentFlags()
      this.listed = false
      await this.enterCall(true)
      if (this.token !== token) return
      this.rejoining = false
      this.reconcile(this.signaling.users)
    } catch {
      if (this.token === token) await this.finish('lost')
    } finally {
      this.rejoining = false
    }
  }

  private async finish(reason: Exclude<EndReason, 'left'>): Promise<void> {
    if (!this.active) return
    const token = this.token
    this.cleanup()
    this.emit('ended', reason)
    await this.backend.leaveCall(token, false).catch(() => undefined)
  }

  private closeConnections(): void {
    this.retries.forEach((timer) => clearInterval(timer))
    this.retries.clear()
    this.timers.forEach((timer) => clearTimeout(timer))
    this.timers.clear()
    this.peers.forEach((peer) => peer.close())
    this.peers.clear()
    this.participants.clear()
    this.restarts.clear()
    this.chains.clear()
    this.traffic.clear()
  }

  private cleanup(): void {
    this.unsubscribe.forEach((off) => off())
    this.unsubscribe = []
    clearInterval(this.watchdog)
    clearTimeout(this.ringTimer)
    this.leaving = null
    this.closeConnections()
    this.speech.stop()
    for (const track of [this.audioTrack, this.videoTrack, this.screenTrack]) {
      if (!track) continue
      track.onended = null
      track.stop()
    }
    this.audioTrack = this.videoTrack = this.screenTrack = null
    this.screenStream = null
    this.localStream = new MediaStream()
    this.speaking = false
    this.flags = 0
    this.token = ''
    this.setStatus('idle')
    this.emitParticipants()
    this.emitLocal()
  }

  private retry(id: string, action: () => void): void {
    this.clearRetry(id)
    this.retries.set(id, setInterval(action, RETRY_MS))
  }

  private clearRetry(id: string): void {
    clearInterval(this.retries.get(id))
    this.retries.delete(id)
  }

  private later(ms: number, action: () => void): void {
    const timer = setTimeout(() => {
      this.timers.delete(timer)
      action()
    }, ms)
    this.timers.add(timer)
  }

  private derive() {
    const publisher = this.signaling.mcu && hasStreams(this.flags) && this.participants.size > 0
    return statusOf({
      online: this.online,
      direct: Boolean(this.joinOptions.direct),
      outgoing: this.joinOptions.outgoing ?? false,
      met: this.met,
      established: this.established,
      others: [...this.participants.values()].map((participant) => participant.connection),
      publisher: publisher
        ? (this.peers.get(key(this.signaling.sessionId, 'video'))?.pc.connectionState ?? 'new')
        : null,
      exhausted: [...this.restarts.values()].some((count) => count > MAX_RESTARTS),
    })
  }

  private updateStatus(): void {
    if (!this.active || this.status === 'joining' || this.rejoining) return
    const status = this.derive()
    if (status === 'connected') this.established = true
    this.setStatus(status)
  }

  private setStatus(status: CallStatus): void {
    if (this.status === status) return
    this.status = status
    this.emit('status', status)
  }

  private patch(sessionId: string, patch: Partial<CallParticipant>): void {
    const participant = this.participants.get(sessionId)
    if (!participant) return
    Object.assign(participant, patch)
    this.emitParticipants()
  }

  private emitParticipants(): void {
    this.emit(
      'participants',
      [...this.participants.values()].map((participant) => ({ ...participant })),
    )
  }

  private emitLocal(): void {
    this.emit('local', this.local)
  }
}

export function iceServers(settings: {
  stunservers?: IceServer[]
  turnservers?: IceServer[]
}): RTCIceServer[] {
  return [...(settings.stunservers ?? []), ...(settings.turnservers ?? [])].filter((s) => s.urls?.length)
}
