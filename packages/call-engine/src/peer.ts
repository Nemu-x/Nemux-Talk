import { Emitter } from '@nemux/shared'
import type { PeerMessage } from '@nemux/signaling'

export type PeerKind = 'video' | 'screen'

export interface PeerOptions {
  id: string
  sid?: string
  kind: PeerKind
  iceServers: RTCIceServer[]
  /** Tracks sent to the other side; null keeps the m-line open for a later replaceTrack(). */
  send: { audio: MediaStreamTrack | null; video: MediaStreamTrack | null } | null
  receive: boolean
  /** The backend refuses a whole offer when one section of it is not allowed. */
  may?: { audio: boolean; video: boolean }
  broadcaster?: string
  nick?: string
  relayOnly?: boolean
}

export interface PeerEvents {
  signal: PeerMessage
  stream: MediaStream
  state: RTCPeerConnectionState
  status: { type: string; payload?: unknown }
}

/** Counters of one connection. Deliberately without addresses, keys or session ids. */
export interface PeerStats {
  kind: PeerKind
  connection: RTCPeerConnectionState
  ice: RTCIceConnectionState
  relay: boolean
  audio: { received: number; sent: number; packets: number; energy: number }
  video: { received: number; sent: number; packets: number }
  lost: number
  roundTripMs: number | null
}

interface Description {
  type: 'offer' | 'answer'
  sdp: string
  nick?: string
}

/**
 * One WebRTC connection. The message shapes follow the protocol of Nextcloud Talk
 * ("offer", "answer", "candidate", "endOfCandidates" plus a "status" data channel).
 */
export class Peer extends Emitter<PeerEvents> {
  readonly id: string
  readonly sid: string
  readonly kind: PeerKind
  readonly stream = new MediaStream()
  readonly pc: RTCPeerConnection
  nick = ''
  closed = false
  private readonly localStream = new MediaStream()
  private audioSender: RTCRtpSender | null = null
  private videoSender: RTCRtpSender | null = null
  private channels = new Map<string, RTCDataChannel>()
  private pendingCandidates: RTCIceCandidateInit[] = []
  private outbox: string[] = []

  constructor(private readonly options: PeerOptions) {
    super()
    this.id = options.id
    this.kind = options.kind
    this.sid = options.sid ?? `${Date.now()}${Math.floor(Math.random() * 1000)}`
    this.pc = new RTCPeerConnection({
      iceServers: options.iceServers,
      iceTransportPolicy: options.relayOnly ? 'relay' : 'all',
    })
    this.pc.onicecandidate = ({ candidate }) => {
      // Firefox ends the list with an empty candidate that other clients cannot read.
      if (!candidate?.candidate || this.closed) return
      const { candidate: line, sdpMid, sdpMLineIndex } = candidate
      // The nesting is historical and required by the mobile clients.
      this.signal('candidate', { candidate: { candidate: line, sdpMid, sdpMLineIndex } })
    }
    this.pc.ontrack = ({ track }) => {
      this.stream.addTrack(track)
      this.emit('stream', this.stream)
    }
    this.pc.onconnectionstatechange = () => this.emit('state', this.pc.connectionState)
    this.pc.ondatachannel = ({ channel }) => this.observe(channel)
  }

  async start(iceRestart = false): Promise<void> {
    if (!this.pc.getTransceivers().length) {
      const direction = (sending: boolean): RTCRtpTransceiverDirection =>
        sending ? (this.options.receive ? 'sendrecv' : 'sendonly') : 'recvonly'
      for (const kind of ['audio', 'video'] as const) {
        // A screen without captured audio has no use for an audio section.
        if (this.kind === 'screen' && kind === 'audio' && !this.options.send?.audio) continue
        const sends = this.options.send !== null && (this.options.may?.[kind] ?? true)
        if (!sends && !this.options.receive) continue
        const track = this.options.send?.[kind] ?? null
        const sender = this.pc.addTransceiver(track ?? kind, {
          direction: direction(sends),
          streams: this.options.send ? [this.localStream] : [],
        }).sender
        if (kind === 'audio') this.audioSender = sender
        else this.videoSender = sender
      }
      if (this.kind === 'video') this.observe(this.pc.createDataChannel('status'))
    }
    const offer = await this.pc.createOffer({ iceRestart })
    await this.pc.setLocalDescription(offer)
    this.signal('offer', this.describe(offer))
  }

  async handle(message: PeerMessage): Promise<void> {
    if (this.closed) return
    switch (message.type) {
      case 'offer': {
        const offer = message.payload as Description
        this.nick ||= offer.nick ?? ''
        await this.pc.setRemoteDescription({ type: 'offer', sdp: offer.sdp })
        if (this.options.send) await this.attachToOffer(this.options.send)
        const answer = await this.pc.createAnswer()
        await this.pc.setLocalDescription(answer)
        this.signal('answer', this.describe(answer))
        await this.flushCandidates()
        break
      }
      case 'answer': {
        if (this.pc.signalingState !== 'have-local-offer') return
        const answer = message.payload as Description
        this.nick ||= answer.nick ?? ''
        await this.pc.setRemoteDescription({ type: 'answer', sdp: answer.sdp })
        await this.flushCandidates()
        break
      }
      case 'candidate': {
        const candidate = (message.payload as { candidate?: RTCIceCandidateInit | null } | null)?.candidate
        if (!candidate?.candidate) return
        if (this.pc.remoteDescription) await this.addCandidate(candidate)
        else this.pendingCandidates.push(candidate)
        break
      }
    }
  }

  async replaceTrack(kind: 'audio' | 'video', track: MediaStreamTrack | null): Promise<void> {
    if (this.options.send) this.options.send[kind] = track
    await (kind === 'audio' ? this.audioSender : this.videoSender)?.replaceTrack(track)
  }

  async stats(): Promise<PeerStats> {
    const result: PeerStats = {
      kind: this.kind,
      connection: this.pc.connectionState,
      ice: this.pc.iceConnectionState,
      relay: false,
      audio: { received: 0, sent: 0, packets: 0, energy: 0 },
      video: { received: 0, sent: 0, packets: 0 },
      lost: 0,
      roundTripMs: null,
    }
    const report = await this.pc.getStats()
    report.forEach((entry: Record<string, unknown>) => {
      const part = entry.kind === 'video' ? result.video : result.audio
      if (entry.type === 'inbound-rtp') {
        part.received += Number(entry.bytesReceived ?? 0)
        part.packets += Number(entry.packetsReceived ?? 0)
        result.lost += Number(entry.packetsLost ?? 0)
        if (entry.kind === 'audio') result.audio.energy += Number(entry.totalAudioEnergy ?? 0)
      }
      if (entry.type === 'outbound-rtp') {
        part.sent += Number(entry.bytesSent ?? 0)
        part.packets += Number(entry.packetsSent ?? 0)
      }
      if (entry.type === 'candidate-pair' && entry.state === 'succeeded' && entry.nominated) {
        const local = report.get(String(entry.localCandidateId)) as { candidateType?: string } | undefined
        result.relay ||= local?.candidateType === 'relay'
        if (typeof entry.currentRoundTripTime === 'number')
          result.roundTripMs = Math.round(entry.currentRoundTripTime * 1000)
      }
    })
    return result
  }

  sendStatus(type: string, payload?: unknown): void {
    const text = JSON.stringify({ type, payload })
    const channel = this.channels.get('status')
    if (channel?.readyState === 'open') channel.send(text)
    else if (this.outbox.length < 32) this.outbox.push(text)
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.pc.close()
    this.removeAll()
  }

  private async attachToOffer(send: NonNullable<PeerOptions['send']>): Promise<void> {
    for (const transceiver of this.pc.getTransceivers()) {
      const kind = transceiver.receiver.track.kind as 'audio' | 'video'
      if (
        transceiver.currentDirection === 'stopped' ||
        (kind === 'audio' ? this.audioSender : this.videoSender)
      )
        continue
      transceiver.direction = 'sendrecv'
      transceiver.sender.setStreams?.(this.localStream)
      await transceiver.sender.replaceTrack(send[kind])
      if (kind === 'audio') this.audioSender = transceiver.sender
      else this.videoSender = transceiver.sender
    }
  }

  private describe(description: RTCSessionDescriptionInit): Description {
    return {
      type: description.type as 'offer' | 'answer',
      sdp: description.sdp ?? '',
      ...(this.options.nick ? { nick: this.options.nick } : {}),
    }
  }

  private signal(type: string, payload: unknown): void {
    this.emit('signal', {
      to: this.id,
      sid: this.sid,
      broadcaster: this.options.broadcaster,
      roomType: this.kind,
      type,
      payload,
    })
  }

  private async flushCandidates(): Promise<void> {
    for (const candidate of this.pendingCandidates.splice(0)) await this.addCandidate(candidate)
  }

  private async addCandidate(candidate: RTCIceCandidateInit): Promise<void> {
    // A single unusable candidate must not break the connection, others may still work.
    await this.pc.addIceCandidate(candidate).catch(() => undefined)
  }

  private observe(channel: RTCDataChannel): void {
    this.channels.set(channel.label, channel)
    const flush = () => {
      if (channel.label === 'status') this.outbox.splice(0).forEach((text) => channel.send(text))
    }
    channel.onopen = flush
    if (channel.readyState === 'open') flush()
    channel.onmessage = ({ data }) => {
      if (typeof data !== 'string' || data.length > 16_384) return
      try {
        const message = JSON.parse(data) as { type?: unknown; payload?: unknown }
        if (typeof message.type === 'string') {
          this.emit('status', { type: message.type, payload: message.payload })
        }
      } catch {
        // Not a Talk status message.
      }
    }
  }
}
