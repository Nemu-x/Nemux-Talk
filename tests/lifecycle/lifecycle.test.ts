import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { APP, Client, NEXTCLOUD, occ, ORIGIN, sql, STOCK_PUSH } from '../support/nextcloud'
import { type Device, PushReceiver } from '../support/push-receiver'
import { snapshot } from '../support/snapshot'

/** Runs on a server without Nemux Talk. The steps build on each other. */
const ARCHIVE = 'build/nemux_talk.tar.gz'
/** What people really have: the archives of the releases, with the checksums that they were published with. */
const RELEASES: Record<string, string> = {
  '0.1.0-alpha.1': '26249dfc3c7d4c24e0156543e00ba83f90f0c969ec5ab096b49de31fa55c0635',
  '0.1.0-alpha.2': 'f8151f008b46ca2d25fc5a0e89f856b9a3f88ed4b164c46d6617bb82f6ec203e',
}
const OLD = process.env.NEMUX_FROM || '0.1.0-alpha.2'
const OLD_FILE = 'build/old/nemux_talk.tar.gz'
const STOCK = '/apps/notifications/api/v2/webpush'
const install = (archive: string, env: Record<string, string> = {}) =>
  execFileSync('scripts/ci/nextcloud.sh', ['install', archive], {
    stdio: 'inherit',
    env: { ...process.env, ...env },
  })

let receiver: PushReceiver
let alice: Client
let bob: Client
let carol: Client
let stock: Device
let device: Device
let token: string
let before: Awaited<ReturnType<typeof snapshot>>

async function stockStillWorks(text: string): Promise<void> {
  await alice.send(token, text)
  if (STOCK_PUSH) {
    expect((await stock.take()).payload).toMatchObject({ app: 'spreed', type: 'chat' })
    return
  }
  const { data } = await bob.http.ocs<object[]>('GET', '/apps/notifications/api/v2/notifications')
  expect(JSON.stringify(data)).toContain(text)
}

/** What people do in Talk, through its own API. Carol has no device, so nothing is pushed. */
async function talkStillWorks(): Promise<void> {
  const room = await alice.api.createGroup('Talk itself')
  await alice.api.addParticipant(room.token, 'carol', 'users')
  const sent = await alice.send(room.token, 'Hello')
  await carol.api.setReaction(room.token, sent.id, '👍', true)
  await alice.api.edit(room.token, sent.id, 'Hello again')
  const { messages } = await carol.api.history(room.token, { limit: 20, includeLast: true })
  expect(messages.find((item) => item.id === sent.id)).toMatchObject({
    message: 'Hello again',
    reactions: { '👍': 1 },
  })
  await alice.api.joinRoom(room.token)
  await alice.api.joinCall(room.token, 3)
  expect((await carol.api.room(room.token)).hasCall).toBe(true)
  await alice.api.leaveCall(room.token)
  await alice.api.leaveRoom(room.token)
  expect((await carol.api.room(room.token)).hasCall).toBe(false)
}

beforeAll(async () => {
  receiver = await new PushReceiver().start()
  ;[alice, bob, carol] = await Promise.all([
    Client.login('alice'),
    Client.login('bob'),
    Client.login('carol'),
  ])
  token = (await alice.api.createOneToOne('bob')).token
  stock = receiver.device()
  if (STOCK_PUSH) {
    const body = {
      endpoint: stock.endpoint,
      uaPublicKey: stock.keys.p256dh,
      auth: stock.keys.auth,
      appTypes: 'all',
    }
    await bob.http.ocs('POST', STOCK, { body })
    const { activationToken } = (await stock.take()).payload
    await bob.http.ocs('POST', `${STOCK}/activate`, { body: { activationToken } })
  }
  await stockStillWorks('Before the installation')
  await talkStillWorks()
  before = await snapshot()

  const release = `https://github.com/Nemu-x/Nemux-Talk/releases/download/v${OLD}/nemux_talk.tar.gz`
  mkdirSync('build/old', { recursive: true })
  execFileSync('curl', ['-fsSL', '--retry', '3', '-o', OLD_FILE, release])
  // Nothing is unpacked before this. The sum is the one in this file, not one from the same place.
  expect(createHash('sha256').update(readFileSync(OLD_FILE)).digest('hex')).toBe(RELEASES[OLD])
})
afterAll(() => receiver.stop())

it.skipIf(!STOCK_PUSH)('has the files of other apps to compare with', () => {
  const routes = before.routes as Record<string, string>
  expect(routes['/index.php/apps/notifications/service-worker.js']).toMatch(/^200 \| \w+\/javascript/)
  expect(before.subscriptions).toContain(stock.endpoint)
})

it('changes nothing else when it is installed', async () => {
  install(OLD_FILE)
  expect(occ('config:app:get', 'nemux_talk', 'installed_version')).toBe(OLD)
  expect(await snapshot()).toEqual(before)
  await stockStillWorks('After the installation')
  await talkStillWorks()
})

it('limits its worker and its manifest to its own path', async () => {
  // Nextcloud remembers the list of apps for some seconds, so a new one is not there at once.
  const status = async () => (await alice.fetch(`${APP}worker.js`)).status
  await expect.poll(status, { timeout: 8000, interval: 250 }).toBe(200)
  const worker = await alice.fetch(`${APP}worker.js`)
  expect(worker.headers.get('service-worker-allowed')).toBe(APP)
  const manifest = await (await alice.fetch(`${APP}app.webmanifest`)).json()
  expect(manifest).toMatchObject({ scope: APP, id: APP })
  expect(manifest.start_url).toContain(manifest.scope)
  // A new session in an answer could replace the one that the person is signed in with.
  for (const file of ['worker.js', 'app.webmanifest']) {
    const response = await fetch(ORIGIN + APP + file, { headers: { connection: 'close' } })
    expect(response.status).toBe(200)
    expect(response.headers.getSetCookie(), file).toEqual([])
  }
  for (const icon of manifest.icons) expect((await alice.fetch(icon.src)).status).toBe(200)
})

it('takes a device and a branding', async () => {
  device = receiver.device()
  await bob.http.ocs('POST', '/apps/nemux_talk/api/v1/push', {
    body: { endpoint: device.endpoint, ...device.keys },
  })
  const { payload } = await device.take()
  await bob.http.ocs('POST', '/apps/nemux_talk/api/v1/push/activate', { body: { token: payload.token } })
  occ('config:app:set', 'nemux_talk', 'name', '--value', 'Example Chat')
  await stockStillWorks('With a device')
  expect((await device.take()).payload).toMatchObject({ t: 'message', body: 'With a device' })
})

/** Everything that somebody could miss after an update: the conversations with what was written and shared. */
async function conversations(): Promise<unknown> {
  const { rooms } = await bob.api.rooms()
  const all = []
  for (const room of rooms.sort((a, b) => a.id - b.id)) {
    const { messages } = await bob.api.history(room.token, { limit: 100, includeLast: true })
    all.push({ room: [room.token, room.displayName, room.notificationLevel, room.isFavorite], messages })
  }
  return all
}

it('keeps its data and everything else when it is updated', async () => {
  const admin = await Client.login('admin')
  const requesttoken = await admin.session.refreshToken()
  const post = async (path: string, body: BodyInit, type?: string) => {
    const headers = { requesttoken, ...(type ? { 'Content-Type': type } : {}) }
    const response = await admin.fetch(`/index.php/apps/nemux_talk/admin/${path}`, {
      method: 'POST',
      headers,
      body,
    })
    expect(response.status, path).toBe(200)
  }
  const colors = { name: 'Example Chat', primaryColor: '#aa3300' }
  const image = (name: string) => {
    const form = new FormData()
    form.append(name, new Blob([readFileSync('apps/web/public/icons/icon-512.png')]), 'logo.png')
    return form
  }
  const first = OLD === '0.1.0-alpha.1'
  if (first) {
    const form = new FormData()
    for (const [name, value] of Object.entries(colors)) form.append(name, value)
    await post('branding', form)
    await post('logo', image('logo'))
  } else {
    const values = {
      ...colors,
      theme: 'amoled',
      welcomeText: 'One\nTwo',
      legalUrl: 'https://example.com/legal',
    }
    await post('branding', JSON.stringify({ values }), 'application/json')
    await post('images/icon', image('icon'))
    await post('images/logo', image('logo'))
    await post('features', JSON.stringify({ features: { screenShare: false } }), 'application/json')
  }
  // An attachment, and the choices that somebody has made in Talk.
  await alice.fetch('/remote.php/dav/files/alice/plan.txt', {
    method: 'PUT',
    headers: { requesttoken: await alice.session.refreshToken() },
    body: 'Tomatoes and basil',
  })
  await alice.http.ocs('POST', '/apps/files_sharing/api/v1/shares', {
    body: { shareType: 10, shareWith: token, path: '/plan.txt' },
  })
  expect((await device.take()).payload.body, 'the push about the file').toContain('plan.txt')
  await bob.api.setFavorite(token, true)
  await bob.api.setNotificationLevel(token, 1)
  // Only some people may use the app, and that has to stay so.
  occ('group:add', 'testers')
  occ('group:adduser', 'testers', 'alice')
  occ('group:adduser', 'testers', 'bob')
  occ('group:adduser', 'testers', 'admin')
  occ('app:enable', 'nemux_talk', '--groups', 'testers')
  const talk = await conversations()
  expect(JSON.stringify(talk)).toContain('plan.txt')
  const manifest = async () => (await alice.fetch(`${APP}app.webmanifest`)).json()
  const old = await manifest()
  expect(old).toMatchObject({ name: 'Example Chat', theme_color: '#aa3300' })
  const key = sql("SELECT configvalue FROM oc_appconfig WHERE configkey = 'push_private_key'")
  const exported = first
    ? ''
    : await admin
        .fetch('/index.php/apps/nemux_talk/admin/export', { headers: { requesttoken } })
        .then((answer) => answer.text())

  // Settings of the administrator that only the command line can change.
  occ('config:app:set', 'nemux_talk', 'push_delivery', '--value', 'auto')
  const settings = () =>
    sql(
      "SELECT configkey, configvalue FROM oc_appconfig WHERE appid = 'nemux_talk' AND configkey NOT IN ('installed_version', 'types') ORDER BY 1",
    )
  const devices = () => sql('SELECT * FROM oc_nemux_push_subs')
  const [oldSettings, oldDevices] = [settings(), devices()]

  // PHP has the old version in its cache, and nobody tells it about the new one.
  const pages: [Client, string][] = [
    [alice, `${APP}app/chats`],
    [alice, `${APP}app.webmanifest`],
    [alice, `${APP}worker.js`],
    [admin, '/index.php/settings/admin/nemux_talk'],
  ]
  const look = async () => {
    const answers = await Promise.all(
      pages.map(async ([client, path]) => {
        const answer = await client.fetch(path, { redirect: 'manual' })
        return [path, answer.status, await answer.text()] as const
      }),
    )
    // Nextcloud itself asks for the upgrade until it has noticed that it is done.
    const upgrading = answers.some(([, status]) => status === 503)
    if (!upgrading) for (const [path, status] of answers) expect([path, status]).toEqual([path, 200])
    return { upgrading, page: answers[0]![2] }
  }
  for (let round = 0; round < 10; round++) await look()
  install(ARCHIVE, { NEMUX_NO_RELOAD: '1' })
  const updated = Date.now()
  await expect.poll(async () => (await look()).upgrading, { timeout: 15_000, interval: 250 }).toBe(false)
  let page = ''
  while (Date.now() - updated < 75_000) {
    const now = await look()
    expect(now.upgrading).toBe(false)
    page = now.page
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  expect(page, 'the new version, without any restart').toContain('nemux-themes')

  expect(await conversations(), 'conversations, messages and attachments').toEqual(talk)
  expect(settings()).toBe(oldSettings)
  expect(settings()).toContain('testers')
  expect(devices(), 'every column of the subscription').toBe(oldDevices)
  expect(occ('config:app:get', 'nemux_talk', 'installed_version')).not.toBe(OLD)
  expect(sql("SELECT configvalue FROM oc_appconfig WHERE configkey = 'push_private_key'")).toBe(key)
  // The same id, or the browser would take it for another app, and with the same icons.
  const { id, start_url, scope, icons } = old
  expect(await manifest()).toMatchObject({ id, start_url, scope, icons, name: 'Example Chat' })
  expect((await alice.fetch(icons[0].src)).status).toBe(200)
  if (!first) {
    const text = (await (await alice.fetch(`${APP}app/chats`)).text()).replaceAll('\\/', '/')
    for (const value of [
      '&quot;theme&quot;:&quot;amoled',
      'example.com/legal',
      'logo.png',
      '&quot;screenShare&quot;:false',
    ])
      expect(text).toContain(value)
  }
  expect(sql('SELECT count(*) FROM oc_nemux_push_stats')).toMatch(/^\d+$/)
  if (!first) {
    // A file that alpha 2 itself has written gives the same branding again.
    const { version, values } = JSON.parse(exported) as { version: number; values: Record<string, string> }
    expect(version).toBe(1)
    const exchange = async (path: string, init: RequestInit) => {
      const headers = { requesttoken: await admin.session.refreshToken(), ...(init.headers as object) }
      const answer = await admin.fetch(`/index.php/apps/nemux_talk/admin/${path}`, { ...init, headers })
      expect(answer.status, path).toBe(200)
      return (await answer.json()) as { values: Record<string, string> }
    }
    await exchange('branding', { method: 'DELETE' })
    const form = new FormData()
    form.append('file', new Blob([exported]), 'branding.json')
    await exchange('import', { method: 'POST', body: form })
    const now = await exchange('export', {})
    expect(now).toMatchObject({ version: 2, values: { ...values, accents: '' } })
  }
  expect(await snapshot()).toEqual(before)
  await stockStillWorks('After the update')
  await talkStillWorks()
  expect((await device.take()).payload).toMatchObject({ t: 'message', body: 'After the update' })
  occ('config:app:set', 'nemux_talk', 'enabled', '--value', 'yes')
}, 240_000)

it('can be limited to a group', async () => {
  occ('group:add', 'pilot')
  occ('group:adduser', 'pilot', 'bob')
  occ('app:enable', 'nemux_talk', '--groups', 'pilot')
  const status = async (client: Client) =>
    (await client.fetch(`${APP}app/chats`, { redirect: 'manual' })).status
  await expect.poll(() => status(alice), { timeout: 8000, interval: 250 }).not.toBe(200)
  await expect.poll(() => status(bob), { timeout: 8000, interval: 250 }).toBe(200)
  expect(sql('SELECT count(*) FROM oc_nemux_push_subs')).toBe('1')
  // Somebody outside of the group writes, and the member still has to be notified. Nextcloud 33
  // does not load the app in the request of that person, see docs/compatibility.md.
  const heard = NEXTCLOUD === '33' ? 0 : 1
  await stockStillWorks('From somebody outside of the group')
  await expect.poll(() => device.unseen(), { timeout: 8000 }).toBe(heard)
  // Bob leaves the group. The device is still known, and nothing may reach it any more.
  occ('group:removeuser', 'pilot', 'bob')
  await expect.poll(() => status(bob), { timeout: 8000, interval: 250 }).not.toBe(200)
  await stockStillWorks('After leaving the group')
  expect(await device.unseen()).toBe(heard)
  occ('app:disable', 'nemux_talk')
  occ('app:enable', 'nemux_talk')
  await expect.poll(() => status(alice), { timeout: 8000, interval: 250 }).toBe(200)
  // Switching the app off is meant to end all notifications; the branding stays.
  expect(sql('SELECT count(*) FROM oc_nemux_push_subs')).toBe('0')
  expect(await (await alice.fetch(`${APP}app.webmanifest`)).json()).toMatchObject({ name: 'Example Chat' })
  expect(await snapshot()).toEqual(before)
})

it('leaves no personal data and nothing else behind when it is removed', async () => {
  occ('app:remove', 'nemux_talk')
  expect(
    sql('SELECT (SELECT count(*) FROM oc_nemux_push_subs) + (SELECT count(*) FROM oc_nemux_push_queue)'),
  ).toBe('0')
  expect(
    sql("SELECT count(*) FROM oc_appconfig WHERE appid = 'nemux_talk' AND configkey = 'push_private_key'"),
  ).toBe('0')
  expect(await snapshot()).toEqual(before)
  await stockStillWorks('After the removal')
  await talkStillWorks()
  // Nextcloud remembers the routes of a removed app for three seconds.
  const status = async () => (await alice.fetch(`${APP}worker.js`)).status
  await expect.poll(status, { timeout: 8000, interval: 250 }).toBe(404)
})

it('lets the old version come back, as the instructions say', async () => {
  install(OLD_FILE)
  expect(occ('config:app:get', 'nemux_talk', 'installed_version')).toBe(OLD)
  const open = async () => (await bob.fetch(`${APP}app/chats`, { redirect: 'manual' })).status
  await expect.poll(open, { timeout: 8000, interval: 250 }).toBe(200)
  expect((await bob.http.ocs('GET', '/apps/nemux_talk/api/v1/push')).status).toBe(200)
  expect(await (await bob.fetch(`${APP}app.webmanifest`)).json()).toMatchObject({ name: 'Example Chat' })
  await stockStillWorks('With the old version again')
  await talkStillWorks()
  expect(await snapshot()).toEqual(before)
})

it('can be installed again', async () => {
  install(ARCHIVE)
  const status = () => bob.http.ocs<object>('GET', '/apps/nemux_talk/api/v1/push').catch(() => null)
  // Nextcloud remembers the list of apps for three seconds.
  await expect.poll(async () => (await status())?.status, { timeout: 8000, interval: 250 }).toBe(200)
  const { data } = (await status())!
  expect(data).toEqual({ publicKey: expect.stringMatching(/^B[\w-]{86}$/), devices: 0 })
  expect(await snapshot()).toEqual(before)
})
