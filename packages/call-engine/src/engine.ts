import { CallFlag, Emitter, type IceServer } from '@nemux/shared'
import type { PeerMessage, Signaling, SignalingUser } from '@nemux/signaling'
import {
  captureTrack,
  classifyMediaError,
  type DevicePreferences,
  MediaError,
  screenShareSupported,
  SpeechDetector,
} from './media'
import { Peer, type PeerKind } from './peer'

const RETRY_MS = 10_000
const DISCONNECT_GRACE_MS = 5000
const MAX_RESTARTS = 5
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

export type CallStatus = 'idle' | 'joining' | 'waiting' | 'connected' | 'reconnecting' | 'failed'

export interface CallEvents {
  participants: CallParticipant[]
  local: LocalMedia
  status: CallStatus
  mediaError: MediaError
  forceMuted: void
  ended: 'left' | 'ended' | 'lost'
}

/** Call endpoints of the Talk API, injected so that the engine is testable without HTTP. */
export interface CallBackend {
  joinCall(token: string, flags: number, silent: boolean, recordingConsent: boolean): Promise<void>
  updateCallFlags(token: string, flags: number): Promise<void>
  leaveCall(token: string, all: boolean): Promise<void>
}

export interface JoinOptions {
  audio: boolean
  video: boolean
  silent?: boolean
  recordingConsent?: boolean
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
      this.signaling.on('sessionLost', () => void this.finish('lost')),
      this.signaling.on('sessionChanged', () => void this.rejoin()),
      this.signaling.on('state', (state) => {
        if (state === 'reconnecting' || state === 'failed') this.setStatus('reconnecting')
        else if (state === 'connected') this.updateStatus()
      }),
    ]
    try {
      // A missing camera or microphone is not a reason to refuse the call.
      if (options.audio) await this.capture('audio').catch((error) => this.reportMedia(error))
      if (options.video) await this.capture('video').catch((error) => this.reportMedia(error))
      this.flags = this.currentFlags()
      await this.backend.joinCall(
        token,
        this.flags,
        options.silent ?? false,
        options.recordingConsent ?? false,
      )
      if (!this.active) return
      this.setStatus('waiting')
      this.reconcile(this.signaling.users)
    } catch (error) {
      this.cleanup()
      throw error
    }
  }

  async leave(forAll = false): Promise<void> {
    if (!this.active) return
    const token = this.token
    this.cleanup()
    this.emit('ended', 'left')
    await this.backend.leaveCall(token, forAll)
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

  /** Statistics of every open connection, used for diagnostics and by the media tests. */
  async stats(): Promise<{ sessionId: string; bytesReceived: number; bytesSent: number; relay: boolean }[]> {
    return Promise.all(
      [...this.peers.values()].map(async (peer) => {
        const result = { sessionId: peer.id, bytesReceived: 0, bytesSent: 0, relay: false }
        const report = await peer.pc.getStats()
        report.forEach((entry: Record<string, unknown>) => {
          if (entry.type === 'inbound-rtp') result.bytesReceived += Number(entry.bytesReceived ?? 0)
          if (entry.type === 'outbound-rtp') result.bytesSent += Number(entry.bytesSent ?? 0)
          if (entry.type === 'candidate-pair' && entry.state === 'succeeded' && entry.nominated) {
            const local = report.get(String(entry.localCandidateId)) as { candidateType?: string } | undefined
            result.relay ||= local?.candidateType === 'relay'
          }
        })
        return result
      }),
    )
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
    if (!this.active || this.status === 'joining') return
    const own = this.signaling.sessionId
    const present = new Map(
      users
        .filter((user) => user.inCall && user.sessionId !== own && !user.internal)
        .map((u) => [u.sessionId, u]),
    )
    for (const sessionId of [...this.participants.keys()]) {
      if (!present.has(sessionId)) this.removeParticipant(sessionId)
    }
    if (this.signaling.mcu && present.size && hasStreams(this.flags)) this.publish()
    for (const user of present.values()) {
      const known = this.participants.get(user.sessionId)
      const media = hasStreams(user.inCall)
      if (!known) {
        this.participants.set(user.sessionId, {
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
        })
        this.connectTo(user)
        this.repeatState(user.sessionId)
        if (this.screenTrack) this.offerScreen(user.sessionId)
      } else if (media && known.connection === 'no-media') {
        known.connection = 'new'
        this.connectTo(user)
      }
    }
    this.updateStatus()
    this.emitParticipants()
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
    const start = () => {
      this.dropPeer(id, false)
      void this.createPeer(own, 'video', { publisher: true })
        .start()
        .catch(() => undefined)
    }
    start()
    this.retry(id, start)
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
        else this.publish()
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
    for (const id of [key(sessionId, 'video'), key(sessionId, 'screen'), key(`out:${sessionId}`, 'screen')]) {
      this.dropPeer(id)
    }
  }

  private dropPeer(id: string, clearRetry = true): void {
    if (clearRetry) this.clearRetry(id)
    this.peers.get(id)?.close()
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
    if (!this.active || this.status === 'joining') return
    this.setStatus('reconnecting')
    const token = this.token
    this.closeConnections()
    try {
      await this.backend.leaveCall(token, false).catch(() => undefined)
      if (!this.active) return
      this.flags = this.currentFlags()
      await this.backend.joinCall(token, this.flags, true, this.joinOptions.recordingConsent ?? false)
      if (!this.active) return
      this.reconcile(this.signaling.users)
    } catch {
      await this.finish('lost')
    }
  }

  private async finish(reason: 'ended' | 'lost'): Promise<void> {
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
  }

  private cleanup(): void {
    this.unsubscribe.forEach((off) => off())
    this.unsubscribe = []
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

  private updateStatus(): void {
    if (!this.active || this.status === 'joining') return
    const states = [...this.participants.values()].map((participant) => participant.connection)
    if (!states.length) this.setStatus('waiting')
    else if (states.some((state) => state === 'connected' || state === 'no-media'))
      this.setStatus('connected')
    else if ([...this.restarts.values()].some((count) => count > MAX_RESTARTS)) this.setStatus('failed')
    else if (states.some((state) => state === 'failed' || state === 'disconnected'))
      this.setStatus('reconnecting')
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
