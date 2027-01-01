import type { SignalingSettings } from '@nemux/shared'
import { ExternalSignaling, parseUser, websocketUrl } from '@nemux/signaling'
import type { TalkApi } from '@nemux/talk-api'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

class FakeSocket {
  static all: FakeSocket[] = []
  readyState = 1
  sent: Record<string, any>[] = [] // eslint-disable-line @typescript-eslint/no-explicit-any
  onopen: (() => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  onclose: (() => void) | null = null
  constructor(readonly url: string) {
    FakeSocket.all.push(this)
  }
  send(text: string) {
    this.sent.push(JSON.parse(text))
  }
  close() {
    this.onclose?.()
  }
  receive(message: object) {
    this.onmessage?.({ data: JSON.stringify(message) })
  }
  last() {
    return this.sent.at(-1)!
  }
}

const settings = {
  server: 'https://hpb.example.com/',
  helloAuthParams: { '1.0': { userid: 'alice', ticket: 't' }, '2.0': { token: 'jwt' } },
} as unknown as SignalingSettings
const api = { http: { root: '/cloud' }, signalingSettings: async () => settings } as unknown as TalkApi
const open = () => {
  const signaling = new ExternalSignaling(api, settings, (url) => new FakeSocket(url) as unknown as WebSocket)
  const socket = FakeSocket.all.at(-1)!
  socket.onopen?.()
  socket.receive({ type: 'welcome', welcome: { features: ['mcu', 'hello-v2'] } })
  return { signaling, socket }
}
const greet = (socket: FakeSocket, sessionid: string) =>
  socket.receive({
    id: socket.last().id,
    type: 'hello',
    hello: { sessionid, resumeid: `resume-${sessionid}` },
  })

beforeEach(() => {
  vi.useFakeTimers()
  FakeSocket.all = []
})
afterEach(() => vi.useRealTimers())

it('builds the address of the signaling server', () => {
  expect(websocketUrl('https://hpb.example.com/standalone-signaling/')).toBe(
    'wss://hpb.example.com/standalone-signaling/spreed',
  )
})

it('says hello with the newest version that both sides know, then joins the room', async () => {
  const { signaling, socket } = open()
  expect(socket.last()).toMatchObject({
    type: 'hello',
    hello: {
      version: '2.0',
      auth: { url: expect.stringContaining('/cloud/ocs/v2.php/'), params: { token: 'jwt' } },
    },
  })
  const joined = signaling.joinRoom('abcd', 'nc-session')
  greet(socket, 's1')
  expect(signaling.mcu).toBe(true)
  expect(socket.last()).toMatchObject({ type: 'room', room: { roomid: 'abcd', sessionid: 'nc-session' } })
  socket.receive({ id: socket.last().id, type: 'room', room: { roomid: 'abcd' } })
  await joined
})

it('leaves the room before it joins again with a new session of Talk', async () => {
  const { signaling, socket } = open()
  greet(socket, 's1')
  const lost = vi.fn()
  signaling.on('sessionLost', lost)
  const answer = (message: object) => socket.receive({ id: socket.last().id, ...message })
  const first = signaling.joinRoom('abcd', 'old')
  answer({ type: 'room', room: { roomid: 'abcd' } })
  await first
  const second = signaling.joinRoom('abcd', 'new')
  expect(socket.sent.slice(-2).map((message) => message.room)).toEqual([
    { roomid: '' },
    { roomid: 'abcd', sessionid: 'new' },
  ])
  answer({ type: 'error', error: { code: 'already_joined' } })
  await second
  expect(lost).not.toHaveBeenCalled()
  const third = signaling.joinRoom('efgh', 'x')
  answer({ type: 'error', error: { code: 'no_such_room' } })
  await expect(third).rejects.toThrow()
  expect(lost).toHaveBeenCalledWith('removed')
})

it('says hello before the server gives up when there is no welcome', () => {
  new ExternalSignaling(api, settings, (url) => new FakeSocket(url) as unknown as WebSocket)
  const socket = FakeSocket.all.at(-1)!
  socket.onopen?.()
  vi.advanceTimersByTime(1500)
  expect(socket.last()).toMatchObject({ type: 'hello', hello: { version: '1.0' } })
})

it('resumes the session after a lost connection and keeps what was sent meanwhile', () => {
  const { signaling, socket } = open()
  greet(socket, 's1')
  const changed = vi.fn()
  signaling.on('sessionChanged', changed)
  socket.close()
  signaling.send({ type: 'candidate', to: 's2', payload: {} })
  vi.advanceTimersByTime(2000)
  const second = FakeSocket.all.at(-1)!
  expect(second).not.toBe(socket)
  second.onopen?.()
  second.receive({ type: 'welcome', welcome: { features: ['mcu'] } })
  expect(second.last().hello).toEqual({ version: '1.0', resumeid: 'resume-s1' })
  greet(second, 's1')
  expect(changed).not.toHaveBeenCalled()
  expect(second.last()).toMatchObject({ type: 'message', message: { data: { type: 'candidate' } } })
})

it('follows who is in the call', () => {
  const { signaling, socket } = open()
  greet(socket, 's1')
  socket.receive({
    type: 'event',
    event: {
      target: 'room',
      type: 'join',
      join: [{ sessionid: 's2', userid: 'bob', user: { displayname: 'Bob' } }],
    },
  })
  socket.receive({
    type: 'event',
    event: { target: 'participants', type: 'update', update: { users: [{ sessionId: 's2', inCall: 7 }] } },
  })
  expect(signaling.users).toMatchObject([{ sessionId: 's2', userId: 'bob', displayName: 'Bob', inCall: 7 }])
  const ended = vi.fn()
  signaling.on('callEnded', ended)
  socket.receive({
    type: 'event',
    event: { target: 'participants', type: 'update', update: { all: true, incall: 0 } },
  })
  expect(ended).toHaveBeenCalledOnce()
  expect(signaling.users[0]!.inCall).toBe(0)
})

it('reads users of both signaling servers', () => {
  expect(parseUser({ sessionid: 'a', roomsessionid: 'b', userid: 'x' })).toMatchObject({
    sessionId: 'a',
    nextcloudSessionId: 'b',
    userId: 'x',
  })
  expect(parseUser({ sessionId: 'a', userId: '', inCall: 3 })).toMatchObject({ userId: null, inCall: 3 })
})
