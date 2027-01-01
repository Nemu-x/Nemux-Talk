import 'fake-indexeddb/auto'
import {
  base64UrlEncode,
  buildNotification,
  deepLink,
  defaultPreferences,
  describe as describeError,
  isIsolatedScope,
  isNew,
  isOver,
  loadDiagnostics,
  loadPreferences,
  savePreferences,
  type NotificationEvent,
  parsePush,
  PushClient,
  PushError,
} from '@nemux/notifications'
import { ApiError } from '@nemux/talk-api'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const ID = '0123456789abcdef'
const message = { v: 1, t: 'message', id: ID, room: 'abcd1234', title: 'Alice', body: 'Hi', at: 1, exp: 2000 }
const event = (patch: object = {}): NotificationEvent => {
  const data = parsePush({ ...message, ...patch })
  if (data.kind !== 'notification') throw new Error(data.kind)
  return data.event
}

describe('parsePush', () => {
  it('accepts what the server sends', () => {
    expect(parsePush({ v: 1, t: 'activation', token: 'a'.repeat(32) })).toEqual({
      kind: 'activation',
      token: 'a'.repeat(32),
    })
    expect(parsePush({ v: 1, t: 'test', id: ID })).toEqual({ kind: 'test', id: ID })
    expect(parsePush({ v: 1, t: 'close', room: 'abcd1234' })).toEqual({ kind: 'close', room: 'abcd1234' })
    expect(event()).toMatchObject({ kind: 'message', room: 'abcd1234', title: 'Alice', expires: 2000 })
  })

  it('treats everything else as unknown', () => {
    for (const raw of [
      null,
      'x',
      [],
      {},
      { ...message, v: 2 },
      { ...message, t: 'evil' },
      { ...message, id: '../x' },
    ]) {
      expect(parsePush(raw)).toEqual({ kind: 'unknown' })
    }
    expect(parsePush({ v: 1, t: 'activation', token: 'https://evil.example' })).toEqual({ kind: 'unknown' })
  })

  it('never makes an address out of a strange room', () => {
    const strange = event({ room: '../../logout' })
    expect(strange.room).toBeNull()
    expect(deepLink(strange)).toBe('app/chats')
    expect(deepLink(event())).toBe('app/chat/abcd1234')
    expect(deepLink(event({ t: 'call' }))).toBe('app/chat/abcd1234?call=1')
  })
})

describe('buildNotification', () => {
  const view = (patch: object = {}, preferences = {}, now = 0) =>
    buildNotification(event(patch), { ...defaultPreferences, ...preferences }, now)

  it('shows the text only when previews are on', () => {
    expect(view()).toMatchObject({ title: 'Alice', options: { body: 'Hi', tag: 'chat:abcd1234' } })
    expect(view({}, { preview: false })).toMatchObject({
      title: 'Nemux Talk',
      options: { body: 'New message' },
    })
    expect(view({ title: undefined, body: undefined }, { locale: 'ru' }).options.body).toBe('Новое сообщение')
  })

  it('rings for a call and replaces it with the missed one', () => {
    const call = view({ t: 'call', title: 'Alice would like to talk with you', body: '' }, {}, 1_990_000)
    expect(call.options).toMatchObject({ requireInteraction: true, tag: 'call:abcd1234', body: '' })
    expect(call.options).toMatchObject({ silent: false, vibrate: expect.any(Array) })
    expect(view({ t: 'call' }, { sound: false }).options).not.toHaveProperty('vibrate')
    expect(call.options.actions?.map((item) => item.action)).toEqual(['open', 'dismiss'])
    expect(call.options).toMatchObject({ timestamp: 1000, data: { call: true, expires: 2000 } })
    const missed = view({ t: 'missed', title: 'You missed a call from Alice', body: '' })
    expect(missed.options).toMatchObject({ requireInteraction: false, tag: 'call:abcd1234' })
  })

  it('does not ring for a call that is long over', () => {
    const late = view({ t: 'call', title: 'Alice would like to talk with you' }, {}, 2_200_000)
    expect(late).toMatchObject({
      title: 'Nemux Talk',
      options: { body: 'Missed call', requireInteraction: false },
    })
  })

  it('offers to read a message without opening it only to people who want that', () => {
    expect(defaultPreferences.markRead).toBe(false)
    expect(view().options).not.toHaveProperty('actions')
    const actions = (patch: object) =>
      view(patch, { markRead: true }).options.actions?.map((item) => item.action)
    expect(actions({})).toEqual(['read'])
    expect(actions({ t: 'mention' })).toEqual(['read'])
    for (const patch of [{ t: 'reaction' }, { t: 'missed' }, { t: 'invitation' }, { room: '../x' }])
      expect(actions(patch), JSON.stringify(patch)).toBeUndefined()
  })

  it('remembers whom it is for', () => {
    expect(view({}, { owner: 'bob' }).options.data).toMatchObject({ owner: 'bob' })
  })

  it('uses an icon of this server only', () => {
    expect(view({}, { icon: '/apps/nemux_talk/icons/icon-192.png?v=1' }).options.icon).toContain('v=1')
    for (const icon of ['', '//evil.example/x.png', 'https://evil.example/x.png', 'data:image/png,x'])
      expect(view({}, { icon }).options, icon).not.toHaveProperty('icon')
  })

  it('knows which ringing notification nobody has taken back', () => {
    expect(isOver({ call: true, expires: 2000 }, 1_990_000)).toBe(false)
    expect(isOver({ call: true, expires: 2000 }, 2_200_000)).toBe(true)
    expect(isOver({ call: false, expires: 2000 }, 2_200_000), 'a missed call stays').toBe(false)
    expect(isOver(null)).toBe(false)
  })

  it('keeps messages apart when grouping is off', () => {
    expect(view({}, { group: false }).options.tag).toBe(ID)
  })
})

it('keeps the worker away from everything that is not Nemux Talk', () => {
  expect(isIsolatedScope('/index.php/apps/nemux_talk/', '')).toBe(true)
  expect(isIsolatedScope('/cloud/apps/nemux_talk/', '/cloud')).toBe(true)
  expect(isIsolatedScope('/talk/', '')).toBe(true)
  expect(isIsolatedScope('/', '')).toBe(false)
  expect(isIsolatedScope('/cloud/', '/cloud')).toBe(false)
  expect(isIsolatedScope('/index.php/', '')).toBe(false)
  expect(isIsolatedScope('talk', '')).toBe(false)
})

describe('PushClient', () => {
  const bytes = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer
  const key = (text: string) => base64UrlEncode(bytes(text))
  let current: ReturnType<typeof subscription> | null
  let created: number

  function subscription(endpoint: string, serverKey: string) {
    return {
      endpoint,
      options: { applicationServerKey: bytes(serverKey) },
      getKey: (name: string) => bytes(name),
      unsubscribe: vi.fn(async () => {
        current = null
        return true
      }),
    }
  }
  const registration = {
    pushManager: {
      getSubscription: async () => current,
      subscribe: async (options: { applicationServerKey: string }) => {
        created++
        current = subscription(`https://push.example.com/${created}`, atob(options.applicationServerKey))
        return current
      },
    },
  } as unknown as ServiceWorkerRegistration

  const http = (save: () => unknown) => {
    const calls: { method: string; route: string; body: unknown }[] = []
    return {
      calls,
      async ocs<T>(method: string, route: string, options: { body?: unknown } = {}) {
        calls.push({ method, route, body: options.body })
        const data = method === 'GET' ? { publicKey: key('server') } : method === 'POST' ? save() : []
        return { data: data as T }
      },
    }
  }

  beforeEach(() => {
    current = null
    created = 0
  })

  it('stays pending until the push has come back', async () => {
    const api = http(() => ({ active: false, sent: true }))
    expect(await new PushClient(api).register(registration, { preview: false, calls: true })).toBe('pending')
    expect(api.calls.at(-1)?.body).toEqual({
      endpoint: 'https://push.example.com/1',
      p256dh: key('p256dh'),
      auth: key('auth'),
      previews: false,
      calls: true,
    })
  })

  it('uses the existing subscription, and a new one after the server changed its key', async () => {
    current = subscription('https://push.example.com/old', 'server')
    const client = new PushClient(http(() => ({ active: true, sent: false })))
    expect(await client.register(registration, defaultPreferences)).toBe('active')
    expect(created).toBe(0)

    const old = (current = subscription('https://push.example.com/old', 'former'))
    await client.register(registration, defaultPreferences)
    expect(old.unsubscribe).toHaveBeenCalledOnce()
    expect(created).toBe(1)
  })

  it('starts over once when the push service has dropped the subscription', async () => {
    current = subscription('https://push.example.com/old', 'server')
    let first = true
    const api = http(() => {
      if (!first) return { active: false, sent: true }
      first = false
      throw new ApiError(410, 'gone')
    })
    expect(await new PushClient(api).register(registration, defaultPreferences)).toBe('pending')
    expect(created).toBe(1)
  })

  it('says so when the server cannot reach the push service', async () => {
    const client = new PushClient(http(() => ({ active: false, sent: false })))
    await expect(client.register(registration, defaultPreferences)).rejects.toEqual(
      new PushError('push-service'),
    )
  })

  it('removes only its own subscription', async () => {
    current = subscription('https://push.example.com/mine', 'server')
    const api = http(() => null)
    await new PushClient(api).unregister(registration)
    expect(api.calls).toEqual([
      {
        method: 'DELETE',
        route: '/apps/nemux_talk/api/v1/push',
        body: { endpoint: 'https://push.example.com/mine' },
      },
    ])
    expect(current).toBeNull()
  })
})

it('keeps endpoints out of error texts', () => {
  expect(describeError(new TypeError('https://push.example.com/secret'))).toBe('TypeError')
  expect(describeError(new PushError('push-service'))).toBe('push-service')
})

describe('storage shared with the worker', () => {
  it('does not lose changes that happen at the same time', async () => {
    await Promise.all([savePreferences({ owner: 'alice' }), savePreferences({ locale: 'ru' })])
    expect(await loadPreferences()).toMatchObject({ owner: 'alice', locale: 'ru', preview: true })
  })

  it('recognises a push that was delivered twice', async () => {
    expect(await isNew(ID)).toBe(true)
    expect(await isNew(ID)).toBe(false)
    expect(await isNew('ffffffffffffffff')).toBe(true)
  })

  it('remembers why the last registration failed', async () => {
    const client = new PushClient({ ocs: () => Promise.reject(new ApiError(429, 'Too many')) })
    await expect(client.register({} as ServiceWorkerRegistration, defaultPreferences)).rejects.toThrow()
    expect((await loadDiagnostics()).lastError).toBe('HTTP 429: Too many')
  })
})
