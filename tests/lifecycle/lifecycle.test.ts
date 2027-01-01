import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { APP, Client, occ, ORIGIN, sql } from '../support/nextcloud'
import { type Device, PushReceiver } from '../support/push-receiver'
import { snapshot } from '../support/snapshot'

/** Runs on a server without Nemux Talk. The steps build on each other. */
const ARCHIVE = 'build/nemux_talk.tar.gz'
/** What people really have: the archive of the last release, not a copy with another number. */
const OLD = {
  version: '0.1.0-alpha.1',
  url: 'https://github.com/Nemu-x/Nemux-Talk/releases/download/v0.1.0-alpha.1',
  file: 'build/old/nemux_talk.tar.gz',
}
const STOCK = '/apps/notifications/api/v2/webpush'
const install = (archive: string) =>
  execFileSync('scripts/ci/nextcloud.sh', ['install', archive], { stdio: 'inherit' })

let receiver: PushReceiver
let alice: Client
let bob: Client
let stock: Device
let device: Device
let token: string
let before: Awaited<ReturnType<typeof snapshot>>

async function stockStillWorks(text: string): Promise<void> {
  await alice.send(token, text)
  expect((await stock.take()).payload).toMatchObject({ app: 'spreed', type: 'chat' })
}

beforeAll(async () => {
  receiver = await new PushReceiver().start()
  ;[alice, bob] = await Promise.all([Client.login('alice'), Client.login('bob')])
  token = (await alice.api.createOneToOne('bob')).token
  stock = receiver.device()
  const body = {
    endpoint: stock.endpoint,
    uaPublicKey: stock.keys.p256dh,
    auth: stock.keys.auth,
    appTypes: 'all',
  }
  await bob.http.ocs('POST', STOCK, { body })
  const { activationToken } = (await stock.take()).payload
  await bob.http.ocs('POST', `${STOCK}/activate`, { body: { activationToken } })
  await stockStillWorks('Before the installation')
  before = await snapshot()

  const download = async (name: string) =>
    Buffer.from(await (await fetch(`${OLD.url}/${name}`)).arrayBuffer())
  const archive = await download('nemux_talk.tar.gz')
  const sums = (await download('SHA256SUMS')).toString()
  expect(sums).toContain(createHash('sha256').update(archive).digest('hex'))
  mkdirSync('build/old', { recursive: true })
  writeFileSync(OLD.file, archive)
})
afterAll(() => receiver.stop())

it('has the files of other apps to compare with', () => {
  const routes = before.routes as Record<string, string>
  expect(routes['/index.php/apps/notifications/service-worker.js']).toMatch(/^200 \| \w+\/javascript/)
  expect(before.subscriptions).toContain(stock.endpoint)
})

it('changes nothing else when it is installed', async () => {
  install(OLD.file)
  expect(occ('config:app:get', 'nemux_talk', 'installed_version')).toBe(OLD.version)
  expect(await snapshot()).toEqual(before)
  await stockStillWorks('After the installation')
})

it('limits its worker and its manifest to its own path', async () => {
  const worker = await alice.fetch(`${APP}worker.js`)
  expect(worker.status).toBe(200)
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

it('keeps its data and everything else when it is updated', async () => {
  device = receiver.device()
  await bob.http.ocs('POST', '/apps/nemux_talk/api/v1/push', {
    body: { endpoint: device.endpoint, ...device.keys },
  })
  const { payload } = await device.take()
  const admin = await Client.login('admin')
  const headers = { requesttoken: await admin.session.refreshToken() }
  const body = new FormData()
  for (const [name, value] of Object.entries({ name: 'Example Chat', primaryColor: '#aa3300' }))
    body.append(name, value)
  const saved = await admin.fetch('/index.php/apps/nemux_talk/admin/branding', {
    method: 'POST',
    headers,
    body,
  })
  expect(saved.status).toBe(200)
  const logo = new FormData()
  logo.append('logo', new Blob([readFileSync('apps/web/public/icons/icon-512.png')]), 'logo.png')
  await admin.fetch('/index.php/apps/nemux_talk/admin/logo', { method: 'POST', headers, body: logo })
  const manifest = async () => (await alice.fetch(`${APP}app.webmanifest`)).json()
  const old = await manifest()
  expect(old).toMatchObject({ name: 'Example Chat', theme_color: '#aa3300' })
  const key = sql("SELECT configvalue FROM oc_appconfig WHERE configkey = 'push_private_key'")

  await bob.http.ocs('POST', '/apps/nemux_talk/api/v1/push/activate', { body: { token: payload.token } })

  install(ARCHIVE)
  expect(occ('config:app:get', 'nemux_talk', 'installed_version')).not.toBe(OLD.version)
  expect(sql("SELECT configvalue FROM oc_appconfig WHERE configkey = 'push_private_key'")).toBe(key)
  // The same id, or the browser would take it for another app, and with the same icons.
  const { id, start_url, scope, icons } = old
  expect(await manifest()).toMatchObject({ id, start_url, scope, icons, name: 'Example Chat' })
  expect((await alice.fetch(icons[0].src)).status).toBe(200)
  expect(sql('SELECT count(*) FROM oc_nemux_push_stats')).toMatch(/^\d+$/)
  expect(await snapshot()).toEqual(before)
  await stockStillWorks('After the update')
  expect((await device.take()).payload).toMatchObject({ t: 'message', body: 'After the update' })
})

it('can be limited to a group', async () => {
  occ('group:add', 'pilot')
  occ('group:adduser', 'pilot', 'bob')
  occ('app:enable', 'nemux_talk', '--groups', 'pilot')
  const status = async (client: Client) =>
    (await client.fetch(`${APP}app/chats`, { redirect: 'manual' })).status
  await expect.poll(() => status(alice), { timeout: 8000, interval: 250 }).not.toBe(200)
  expect(await status(bob)).toBe(200)
  expect(sql('SELECT count(*) FROM oc_nemux_push_subs')).toBe('1')
  // Somebody outside of the group writes, and the member still has to be notified.
  const count = device.received.length
  await stockStillWorks('From somebody outside of the group')
  await expect.poll(() => device.received.length, { timeout: 8000 }).toBe(count + 1)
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
  // Nextcloud remembers the routes of a removed app for three seconds.
  const status = async () => (await alice.fetch(`${APP}worker.js`)).status
  await expect.poll(status, { timeout: 8000, interval: 250 }).toBe(404)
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
