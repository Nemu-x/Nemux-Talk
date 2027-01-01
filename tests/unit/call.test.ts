import { CallFlag } from '@nemux/shared'
import { CallEngine, MediaError } from '@nemux/call-engine'
import { Emitter } from '@nemux/shared'
import type { PeerMessage, SignalingEvents, SignalingUser } from '@nemux/signaling'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** Connections without a network. The browser tests check real media. */
class FakeTrack {
  enabled = true
  readyState = 'live'
  onended: (() => void) | null = null
  constructor(readonly kind: string) {}
  stop() {
    this.readyState = 'ended'
  }
}
class FakeStream {
  constructor(private tracks: FakeTrack[] = []) {}
  getTracks = () => this.tracks
  getAudioTracks = () => this.tracks.filter((track) => track.kind === 'audio')
  getVideoTracks = () => this.tracks.filter((track) => track.kind === 'video')
  addTrack = (track: FakeTrack) => void this.tracks.push(track)
}
class FakeConnection {
  static all: FakeConnection[] = []
  connectionState = 'new'
  signalingState = 'stable'
  localDescription: { type: string } | null = null
  remoteDescription: { type: string } | null = null
  restarts = 0
  candidates: unknown[] = []
  onconnectionstatechange: (() => void) | null = null
  private transceivers: object[] = []
  constructor(readonly config: RTCConfiguration) {
    FakeConnection.all.push(this)
  }
  getTransceivers = () => this.transceivers
  addTransceiver() {
    const sender = { replaceTrack: async () => undefined }
    this.transceivers.push({ sender })
    return { sender }
  }
  createDataChannel = (label: string) => ({ label, readyState: 'connecting', send: () => undefined })
  createOffer = async ({ iceRestart }: { iceRestart?: boolean } = {}) => {
    if (iceRestart) this.restarts++
    return { type: 'offer', sdp: 'offer' }
  }
  createAnswer = async () => ({ type: 'answer', sdp: 'answer' })
  async setLocalDescription(description: { type: string }) {
    this.localDescription = description
    this.signalingState = description.type === 'offer' ? 'have-local-offer' : 'stable'
  }
  async setRemoteDescription(description: { type: string }) {
    this.remoteDescription = description
    this.signalingState = description.type === 'offer' ? 'have-remote-offer' : 'stable'
  }
  addIceCandidate = async (candidate: unknown) => void this.candidates.push(candidate)
  close() {
    this.connectionState = 'closed'
  }
  become(state: string) {
    this.connectionState = state
    this.onconnectionstatechange?.()
  }
}

class FakeSignaling extends Emitter<SignalingEvents> {
  kind = 'internal' as const
  settings = { stunservers: [], turnservers: [{ urls: ['turn:turn.example.com'] }] } as never
  sessionId = 'm'
  users: SignalingUser[] = []
  mcu = false
  sent: PeerMessage[] = []
  requested: string[] = []
  send = (message: PeerMessage) => void this.sent.push(message)
  requestOffer = (sessionId: string) => void this.requested.push(sessionId)
  sendOffer = () => undefined
  joinRoom = async () => undefined
  leaveRoom = async () => undefined
  close = () => undefined
  show(...users: [string, number][]) {
    this.users = users.map(([sessionId, inCall]) => ({
      sessionId,
      inCall,
      nextcloudSessionId: sessionId,
      userId: sessionId,
      displayName: `User ${sessionId}`,
      internal: false,
    }))
    this.emit('users', this.users)
  }
}

const AUDIO = CallFlag.InCall | CallFlag.WithAudio
const settle = () => vi.advanceTimersByTimeAsync(0)
let signaling: FakeSignaling
let engine: CallEngine
let getUserMedia: ReturnType<typeof vi.fn>
const backend = { joinCall: vi.fn(), updateCallFlags: vi.fn(), leaveCall: vi.fn() }
const offers = () => signaling.sent.filter((message) => message.type === 'offer')

beforeEach(() => {
  vi.useFakeTimers()
  FakeConnection.all = []
  Object.values(backend).forEach((mock) => mock.mockReset().mockResolvedValue(undefined))
  getUserMedia = vi.fn(async (wanted: MediaStreamConstraints) => {
    return new FakeStream([new FakeTrack(wanted.video ? 'video' : 'audio')])
  })
  vi.stubGlobal('RTCPeerConnection', FakeConnection)
  vi.stubGlobal('MediaStream', FakeStream)
  Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true })
  signaling = new FakeSignaling()
  engine = new CallEngine(signaling as never, backend, 'Me')
})
afterEach(async () => {
  await engine.leave()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('joining', () => {
  it('tells the server what this side sends', async () => {
    await engine.join('room', { audio: true, video: false })
    expect(backend.joinCall).toHaveBeenCalledWith('room', AUDIO, false, false)
    expect(engine.status).toBe('waiting')
  })

  it('goes on without a microphone and says why', async () => {
    getUserMedia.mockRejectedValue(new DOMException('no', 'NotAllowedError'))
    const errors: MediaError[] = []
    engine.on('mediaError', (error) => errors.push(error))
    await engine.join('room', { audio: true, video: false })
    expect(backend.joinCall).toHaveBeenCalledWith('room', CallFlag.InCall, false, false)
    expect(errors).toHaveLength(1)
  })

  it('releases the microphone when the server refuses', async () => {
    backend.joinCall.mockRejectedValue(new Error('no'))
    await expect(engine.join('room', { audio: true, video: false })).rejects.toThrow('no')
    const stream = (await getUserMedia.mock.results[0]!.value) as FakeStream
    expect(stream.getTracks()[0]!.readyState).toBe('ended')
    expect(engine.active).toBe(false)
  })
})

describe('peer connections', () => {
  it('are started by the larger session id only, so both sides do not call each other', async () => {
    await engine.join('room', { audio: true, video: false })
    signaling.show(['a', AUDIO], ['z', AUDIO], ['m', AUDIO])
    await settle()
    expect(offers().map((message) => message.to)).toEqual(['a'])
  })

  it('answer an offer with the same id and wait for the offer before candidates', async () => {
    await engine.join('room', { audio: true, video: false })
    signaling.show(['z', AUDIO])
    const base = { from: 'z', sid: '7', roomType: 'video' }
    signaling.emit('message', { ...base, type: 'offer', payload: { type: 'offer', sdp: 'x' } })
    signaling.emit('message', {
      ...base,
      type: 'candidate',
      payload: { candidate: { candidate: 'candidate:1', sdpMid: '0' } },
    })
    await settle()
    expect(signaling.sent.find((message) => message.type === 'answer')).toMatchObject({ to: 'z', sid: '7' })
    expect(FakeConnection.all.at(-1)!.candidates).toHaveLength(1)
  })

  it('ignore offers of people who are not in the call', async () => {
    await engine.join('room', { audio: true, video: false })
    signaling.emit('message', { from: 'x', type: 'offer', roomType: 'video', payload: { sdp: 'x' } })
    await settle()
    expect(FakeConnection.all).toHaveLength(0)
  })

  it('restart after a failure, and give up in the end', async () => {
    await engine.join('room', { audio: true, video: false })
    signaling.show(['a', AUDIO])
    await settle()
    const connection = FakeConnection.all[0]!
    connection.become('connected')
    expect(engine.status).toBe('connected')
    for (let attempt = 0; attempt < 6; attempt++) {
      connection.signalingState = 'stable'
      connection.become('failed')
      await settle()
    }
    expect(connection.restarts).toBe(5)
    expect(engine.status).toBe('failed')
  })

  it('use only relays when that is asked for', async () => {
    engine.relayOnly = true
    await engine.join('room', { audio: true, video: false })
    signaling.show(['a', AUDIO])
    await settle()
    expect(FakeConnection.all[0]!.config).toMatchObject({
      iceTransportPolicy: 'relay',
      iceServers: [{ urls: ['turn:turn.example.com'] }],
    })
  })

  it('close when somebody leaves', async () => {
    await engine.join('room', { audio: true, video: false })
    signaling.show(['a', AUDIO])
    await settle()
    signaling.show()
    expect(FakeConnection.all[0]!.connectionState).toBe('closed')
    expect(engine.status).toBe('waiting')
  })
})

it('asks the High Performance Backend for every stream and sends its own once', async () => {
  signaling.mcu = true
  await engine.join('room', { audio: true, video: false })
  signaling.show(['a', AUDIO], ['b', AUDIO], ['c', CallFlag.InCall])
  await settle()
  expect(signaling.requested).toEqual(['a', 'b'])
  expect(offers().map((message) => message.to)).toEqual(['m'])
  await vi.advanceTimersByTimeAsync(10_000)
  expect(signaling.requested, 'asks again without an answer').toEqual(['a', 'b', 'a', 'b'])
})

it('mutes when a moderator says so, and never unmutes', async () => {
  await engine.join('room', { audio: true, video: false })
  const control = (action: string) =>
    signaling.emit('message', { from: 'z', type: 'control', payload: { action, peerId: 'm' } })
  control('forceMute')
  await settle()
  expect(engine.local.audio).toBe(false)
  control('forceUnmute')
  await settle()
  expect(engine.local.audio).toBe(false)
})

it('turns off the camera itself, not only the picture', async () => {
  await engine.join('room', { audio: false, video: true })
  const track = engine.local.stream.getVideoTracks()[0] as unknown as FakeTrack
  await engine.setVideo(false)
  expect(track.readyState).toBe('ended')
})

it('releases everything when the call ends', async () => {
  const ended = vi.fn()
  engine.on('ended', ended)
  await engine.join('room', { audio: true, video: true })
  const tracks = engine.local.stream.getTracks() as unknown as FakeTrack[]
  signaling.show(['a', AUDIO])
  await settle()
  signaling.emit('callEnded', undefined)
  await settle()
  expect(ended).toHaveBeenCalledWith('ended')
  expect(tracks.map((track) => track.readyState)).toEqual(['ended', 'ended'])
  expect(FakeConnection.all.every((item) => item.connectionState === 'closed')).toBe(true)
  expect(backend.leaveCall).toHaveBeenCalledWith('room', false)
})
