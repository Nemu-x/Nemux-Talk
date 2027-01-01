import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { Client, occ, PASSWORD, runPushJob, shell, sql, STOCK_PUSH } from '../support/nextcloud'
import { type Device, PushReceiver } from '../support/push-receiver'

const PUSH = '/apps/nemux_talk/api/v1/push'
const STOCK = '/apps/notifications/api/v2/webpush'

let receiver: PushReceiver
let alice: Client
let bob: Client
let carol: Client
/** Conversation of Alice and Bob. */
let direct: string

const register = (client: Client, device: Device, options: object = {}) =>
  client.http.ocs<{ active: boolean; sent: boolean }>('POST', PUSH, {
    body: { endpoint: device.endpoint, ...device.keys, ...options },
  })

/** A device that went through the whole handshake. */
async function activeDevice(client: Client, options: object = {}): Promise<Device> {
  const device = receiver.device()
  expect((await register(client, device, options)).data).toEqual({ active: false, sent: true })
  const { payload } = await device.take()
  expect(payload).toMatchObject({ v: 1, t: 'activation', token: expect.stringMatching(/^[0-9a-f]{32}$/) })
  await client.http.ocs('POST', `${PUSH}/activate`, { body: { token: payload.token } })
  return device
}

const attendee = async (client: Client, token: string, user: string) =>
  (await client.api.participants(token)).find((item) => item.actorId === user)!.attendeeId

async function group(name: string, ...members: string[]): Promise<string> {
  const room = await alice.api.createGroup(name)
  for (const member of members) await alice.api.addParticipant(room.token, member, 'users')
  return room.token
}

beforeAll(async () => {
  receiver = await new PushReceiver().start()
  ;[alice, bob, carol] = await Promise.all([
    Client.login('alice'),
    Client.login('bob'),
    Client.login('carol'),
  ])
  direct = (await alice.api.createOneToOne('bob')).token
})
afterAll(() => receiver.stop())
afterEach(() => {
  expect(receiver.problems).toEqual([])
  sql('DELETE FROM oc_nemux_push_queue; DELETE FROM oc_nemux_push_calls; DELETE FROM oc_nemux_push_subs')
})

describe('subscription', () => {
  it('sends nothing but the activation until the token has come back', async () => {
    const device = receiver.device()
    await register(bob, device)
    const { payload, headers } = await device.take()
    expect(headers).toMatchObject({ 'content-encoding': 'aes128gcm', urgency: 'high' })
    await alice.send(direct, 'Too early')
    expect(await device.unseen()).toBe(0)

    await expect(
      alice.http.ocs('POST', `${PUSH}/activate`, { body: { token: payload.token } }),
      'the token of somebody else',
    ).rejects.toMatchObject({ status: 404 })
    await bob.http.ocs('POST', `${PUSH}/activate`, { body: { token: payload.token } })
    expect((await register(bob, device)).data.active).toBe(true)
    await alice.send(direct, 'Now')
    expect((await device.take()).payload).toMatchObject({ t: 'message', body: 'Now' })
  })

  it('accepts only push services as address', async () => {
    const { keys } = receiver.device()
    for (const endpoint of [
      'https://evil.example/push',
      'http://fcm.googleapis.com/fcm/send/x',
      'https://fcm.googleapis.com.evil.example/x',
      'https://fcm.googleapis.com@evil.example/x',
      'https://evil.example#.push.services.mozilla.com/x',
      'https://evil.example\\.push.apple.com/x',
      'https://fcm.googleapis.com:8080/x',
      'https://127.0.0.1/x',
      'https://[::1]/x',
      'https://localhost/x',
      'https://localhost:8444/x',
      'https://169.254.169.254/latest/meta-data',
      'file:///etc/passwd',
      'https://fcm.googleapis.com/',
    ]) {
      await expect(
        bob.http.ocs('POST', PUSH, { body: { endpoint, ...keys } }),
        endpoint,
      ).rejects.toMatchObject({
        status: 400,
        message: 'endpoint',
      })
    }
  })

  it('refuses keys that are not valid', async () => {
    const device = receiver.device()
    for (const wrong of [{ p256dh: 'AAAA' }, { p256dh: `BA${'A'.repeat(85)}` }, { auth: 'short' }]) {
      await expect(register(bob, device, wrong)).rejects.toMatchObject({ status: 400, message: 'keys' })
    }
    expect(device.requests).toBe(0)
  })

  it('belongs to one person, and moves with the browser', async () => {
    const device = await activeDevice(bob)
    const body = { endpoint: device.endpoint }
    await expect(carol.http.ocs('POST', `${PUSH}/test`, { body })).rejects.toMatchObject({ status: 404 })
    await carol.http.ocs('DELETE', PUSH, { body })
    expect((await bob.http.ocs<{ devices: number }>('GET', PUSH)).data.devices).toBe(1)

    // Carol signs in to the same browser profile.
    await register(carol, device)
    await device.take()
    await alice.send(direct, 'For Bob only')
    expect(await device.unseen()).toBe(0)
    expect((await bob.http.ocs<{ devices: number }>('GET', PUSH)).data.devices).toBe(0)
  })

  it('belongs to the session, whatever the request says', async () => {
    const device = receiver.device()
    await register(bob, device, { uid: 'alice', userId: 'alice', user: 'alice' })
    expect(sql('SELECT uid FROM oc_nemux_push_subs')).toBe('bob')
  })

  it('needs a session, and refuses a request that another website could send', async () => {
    const device = receiver.device()
    const init = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ endpoint: device.endpoint, ...device.keys }),
    }
    expect([401, 403, 412]).toContain((await bob.fetch(`/ocs/v2.php${PUSH}`, init)).status)
    const headers = { ...init.headers, 'OCS-APIRequest': 'true' }
    expect((await new Client().fetch(`/ocs/v2.php${PUSH}`, { ...init, headers })).status).toBe(401)
    expect(sql('SELECT count(*) FROM oc_nemux_push_subs')).toBe('0')
    expect(device.requests).toBe(0)
  })

  it('gets nothing for an account that was switched off', async () => {
    const device = await activeDevice(bob)
    occ('user:disable', 'bob')
    try {
      await alice.send(direct, 'To a disabled account')
      expect(await device.unseen()).toBe(0)
    } finally {
      occ('user:enable', 'bob')
      bob = await Client.login('bob')
    }
  })

  it('can be tested', async () => {
    const device = await activeDevice(bob)
    const { data } = await bob.http.ocs<{ id: string }>('POST', `${PUSH}/test`, {
      body: { endpoint: device.endpoint },
    })
    expect((await device.take()).payload).toEqual({ v: 1, t: 'test', id: data.id })
  })

  it('ends with signing out, on this device only', async () => {
    const second = await Client.login('bob')
    const [stays, goes] = [await activeDevice(bob), await activeDevice(second)]
    await second.logout()
    await alice.send(direct, 'After signing out')
    expect((await stays.take()).payload.body).toBe('After signing out')
    expect(await goes.unseen()).toBe(0)
  })

  it('ends when the session is revoked', async () => {
    const second = await Client.login('bob')
    const device = await activeDevice(second)
    const ids = sql(`SELECT token_id FROM oc_nemux_push_subs`)
    expect(Number(ids)).toBeGreaterThan(0)
    const response = await bob.fetch(`/index.php/settings/personal/authtokens/${ids}`, {
      method: 'DELETE',
      headers: {
        requesttoken: bob.session.requestToken,
        // Nextcloud wants to see the password again for this.
        Authorization: `Basic ${Buffer.from(`bob:${PASSWORD}`).toString('base64')}`,
      },
    })
    expect(response.status).toBe(200)
    await alice.send(direct, 'After revoking')
    expect(await device.unseen()).toBe(0)
  })

  it('survives a new server key by registering again', async () => {
    const device = await activeDevice(bob)
    const before = (await bob.http.ocs<{ publicKey: string }>('GET', PUSH)).data.publicKey
    occ('nemux_talk:push:rotate-keys')
    const current = async () => (await bob.http.ocs<{ publicKey: string }>('GET', PUSH)).data.publicKey
    // Nextcloud keeps settings in memory for three seconds.
    await expect.poll(current, { timeout: 8000, interval: 250 }).not.toBe(before)
    const after = await current()
    await alice.send(direct, 'Old key')
    expect(await device.unseen()).toBe(0)
    const renewed = await activeDevice(bob)
    await alice.send(direct, 'New key')
    expect(await renewed.take()).toMatchObject({ senderKey: after, payload: { body: 'New key' } })
  })

  it('keeps the private key encrypted and out of the configuration list', () => {
    expect(occ('config:list', 'nemux_talk')).not.toContain('PRIVATE KEY')
    expect(sql("SELECT configvalue FROM oc_appconfig WHERE configkey = 'push_private_key'")).not.toContain(
      'PRIVATE KEY',
    )
  })
})

describe('messages', () => {
  it('reach every device exactly once, with or without text', async () => {
    const second = await Client.login('bob')
    const [open, discreet] = [await activeDevice(bob), await activeDevice(second, { previews: false })]
    await alice.send(direct, 'Secret plan')
    const push = await open.take()
    expect(push.payload).toMatchObject({ t: 'message', room: direct, body: 'Secret plan' })
    expect(push.payload.title).toContain('Alice')
    expect(Number(push.headers.ttl)).toBeGreaterThan(86_000)
    const silent = (await discreet.take()).payload
    expect(silent).toMatchObject({ t: 'message', room: direct })
    expect(silent).not.toHaveProperty('title')
    expect(silent).not.toHaveProperty('body')
    expect(await open.unseen()).toBe(0)
    expect(await discreet.unseen(0)).toBe(0)
  })

  it('names replies, mentions and reactions', async () => {
    const token = await group('Kinds', 'bob', 'carol')
    const device = await activeDevice(bob)
    const own = await bob.send(token, 'Question')
    await alice.send(token, 'Answer', own.id)
    expect((await device.take()).payload).toMatchObject({ t: 'reply', room: token })
    await alice.send(token, 'Hello @"bob"')
    expect((await device.take()).payload).toMatchObject({ t: 'mention' })
    await alice.api.setReaction(token, own.id, '🎉', true)
    expect((await device.take()).payload).toMatchObject({ t: 'reaction' })
    await bob.api.setNotificationLevel(token, 2)
    await alice.send(token, 'Without mention')
    expect(await device.unseen(), 'only mentions').toBe(0)
    await bob.api.setNotificationLevel(token, 1)
    await alice.send(token, 'Everything')
    expect((await device.take()).payload).toMatchObject({ t: 'message', body: 'Everything' })
  })

  it('respect muted conversations and "do not disturb"', async () => {
    const device = await activeDevice(bob)
    const status = (statusType: string) =>
      bob.http.ocs('PUT', '/apps/user_status/api/v1/user_status/status', { body: { statusType } })
    await bob.api.setNotificationLevel(direct, 3)
    await alice.send(direct, 'Muted')
    expect(await device.unseen()).toBe(0)
    await bob.api.setNotificationLevel(direct, 1)
    await status('dnd')
    await alice.send(direct, 'Do not disturb')
    expect(await device.unseen()).toBe(0)
    await status('online')
    await alice.send(direct, 'Back again')
    expect((await device.take()).payload.body).toBe('Back again')
  })

  it('are not delayed by a slow push service', async () => {
    const device = await activeDevice(bob)
    device.answers = [{ status: 201, delayMs: 4000 }]
    const start = Date.now()
    await alice.send(direct, 'Quick')
    expect(Date.now() - start).toBeLessThan(2000)
    expect((await device.take()).payload.body).toBe('Quick')
  })

  it('are sent again after a failure, but not for ever and not twice', async () => {
    const device = await activeDevice(bob)
    device.answers = [{ status: 503 }, { status: 429, headers: { 'Retry-After': '1200' } }]
    await alice.send(direct, 'Persistent')
    await expect.poll(() => sql('SELECT attempts FROM oc_nemux_push_queue')).toBe('1')
    expect(sql('SELECT notification FROM oc_nemux_push_queue'), 'no text in the database').not.toContain(
      'Persistent',
    )
    await runPushJob()
    const wait = Number(sql('SELECT next_at FROM oc_nemux_push_queue')) - Date.now() / 1000
    expect(wait, 'Retry-After').toBeGreaterThan(1100)
    await runPushJob()
    expect((await device.take()).payload.body).toBe('Persistent')
    await runPushJob()
    expect(await device.unseen()).toBe(0)
    expect(sql('SELECT count(*) FROM oc_nemux_push_queue')).toBe('0')
  })

  it('stop when the push service says that the browser is gone', async () => {
    const device = await activeDevice(bob)
    device.answers = [{ status: 410 }]
    await alice.send(direct, 'Anybody there?')
    await expect.poll(() => sql('SELECT count(*) FROM oc_nemux_push_subs')).toBe('0')
    expect(sql('SELECT count(*) FROM oc_nemux_push_queue')).toBe('0')
  })

  it('never follow a redirect of a push service', async () => {
    const [device, target] = [await activeDevice(bob), receiver.device()]
    device.answers = [{ status: 307, headers: { Location: target.endpoint } }]
    await alice.send(direct, 'Redirect')
    expect(await target.unseen()).toBe(0)
    expect(target.requests).toBe(0)
  })

  it('do not reach people who have left, not even with a delay', async () => {
    const token = await group('Former members', 'bob')
    const device = await activeDevice(bob)
    device.answers = [{ status: 503 }]
    await alice.send(token, 'For @"bob"')
    await expect.poll(() => sql('SELECT count(*) FROM oc_nemux_push_queue')).toBe('1')
    const body = { attendeeId: await attendee(alice, token, 'bob') }
    await alice.http.ocs('DELETE', `/apps/spreed/api/v4/room/${token}/attendees`, { body })
    await runPushJob()
    await alice.send(token, 'Without @"bob"')
    expect(await device.unseen()).toBe(0)
  })
})

describe('calls', () => {
  const start = async (client: Client, token: string, flags = 7) => {
    await client.api.joinRoom(token)
    await client.api.joinCall(token, flags)
  }

  it('ring quickly, and become a missed call', async () => {
    const device = await activeDevice(bob)
    await start(alice, direct)
    const push = await device.take()
    expect(push.payload).toMatchObject({ t: 'call', room: direct })
    expect(push.headers).toMatchObject({ urgency: 'high', topic: expect.stringMatching(/^[\w-]{32}$/) })
    expect(Number(push.headers.ttl)).toBeLessThanOrEqual(45)
    expect(Number(push.payload.exp) - Number(push.payload.at)).toBe(45)
    await alice.api.leaveCall(direct)
    const missed = await device.take()
    expect(missed.payload).toMatchObject({
      t: 'missed',
      room: direct,
      title: expect.stringContaining('missed'),
    })
    expect(missed.headers.topic).toBe(push.headers.topic)
    await alice.api.leaveRoom(direct)
  })

  it('stop ringing on the other devices when one answers', async () => {
    const second = await Client.login('bob')
    const [phone, desktop] = [await activeDevice(bob), await activeDevice(second)]
    await start(alice, direct)
    await Promise.all([phone.take(), desktop.take()])
    await start(bob, direct)
    expect((await desktop.take()).payload).toEqual({ v: 1, t: 'close', room: direct })
    await bob.api.leaveCall(direct)
    await alice.api.leaveCall(direct)
    await phone.take()
    expect(await desktop.unseen(), 'an answered call is not a missed one').toBe(0)
    await bob.api.leaveRoom(direct)
    await alice.api.leaveRoom(direct)
  })

  it('stay away when they are switched off for the device', async () => {
    const device = await activeDevice(bob, { calls: false })
    await start(alice, direct)
    await alice.api.leaveCall(direct)
    await alice.api.leaveRoom(direct)
    expect(await device.unseen()).toBe(0)
  })

  it('reach the members of a group', async () => {
    const token = await group('Team call', 'bob', 'carol')
    const devices = [await activeDevice(bob), await activeDevice(carol)]
    await start(alice, token, 3)
    for (const device of devices)
      expect((await device.take()).payload).toMatchObject({ t: 'call', room: token })
    await alice.api.leaveCall(token)
    await alice.api.leaveRoom(token)
  })
})

describe('the notifications of Nextcloud', () => {
  it.skipIf(!STOCK_PUSH)('keep their own subscription in the same browser session', async () => {
    const stock = receiver.device()
    const body = {
      endpoint: stock.endpoint,
      uaPublicKey: stock.keys.p256dh,
      auth: stock.keys.auth,
      appTypes: 'all',
    }
    expect((await bob.http.ocs('POST', STOCK, { body })).status).toBe(201)
    const { activationToken } = (await stock.take()).payload
    await bob.http.ocs('POST', `${STOCK}/activate`, { body: { activationToken } })
    const row = sql('SELECT * FROM oc_notifications_webpush')

    const own = await activeDevice(bob)
    expect(sql('SELECT * FROM oc_notifications_webpush'), 'after registering').toBe(row)
    await alice.send(direct, 'For both')
    expect((await own.take()).payload).toMatchObject({ t: 'message', body: 'For both' })
    expect((await stock.take()).payload).toMatchObject({ app: 'spreed', type: 'chat' })

    await bob.http.ocs('DELETE', PUSH, { body: { endpoint: own.endpoint } })
    expect(sql('SELECT * FROM oc_notifications_webpush'), 'after removing').toBe(row)
    await alice.send(direct, 'Only stock')
    expect((await stock.take()).payload).toMatchObject({ app: 'spreed' })
    expect(await own.unseen(500)).toBe(0)

    const { data } = await bob.http.ocs<unknown[]>('GET', '/apps/notifications/api/v2/notifications')
    expect(data.length, 'the list of notifications is still complete').toBeGreaterThan(0)
    await bob.http.ocs('DELETE', STOCK)
  })
})

it('writes neither addresses nor texts into the log', () => {
  const log = shell('cat data/nextcloud.log')
  expect(log).not.toContain('localhost:8443/push/')
  expect(log).not.toContain('Secret plan')
  expect(log).not.toMatch(/"level":[34],[^\n]*nemux_talk/)
})
