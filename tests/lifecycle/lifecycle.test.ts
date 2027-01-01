import { execFileSync } from 'node:child_process'
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { APP, Client, occ, ORIGIN, sql } from '../support/nextcloud'
import { type Device, PushReceiver } from '../support/push-receiver'
import { snapshot } from '../support/snapshot'

/** Runs on a server without Nemux Talk. The steps build on each other. */
const ARCHIVE = 'build/nemux_talk.tar.gz'
const OLD = 'build/old'
const STOCK = '/apps/notifications/api/v2/webpush'
const install = (archive: string) =>
  execFileSync('scripts/ci/nextcloud.sh', ['install', archive], { stdio: 'inherit' })

let receiver: PushReceiver
let alice: Client
let bob: Client
let stock: Device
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

  // The same app with a lower version stands in for the previous release.
  rmSync(OLD, { recursive: true, force: true })
  cpSync('build/nemux_talk', `${OLD}/nemux_talk`, { recursive: true })
  const info = readFileSync(`${OLD}/nemux_talk/appinfo/info.xml`, 'utf8')
  writeFileSync(`${OLD}/nemux_talk/appinfo/info.xml`, info.replace(/<version>[^<]+/, '<version>0.0.1'))
  execFileSync('tar', ['-czf', 'old.tar.gz', 'nemux_talk'], { cwd: OLD })
})
afterAll(() => receiver.stop())

it('has the files of other apps to compare with', () => {
  const routes = before.routes as Record<string, string>
  expect(routes['/index.php/apps/notifications/service-worker.js']).toMatch(/^200 \| \w+\/javascript/)
  expect(before.subscriptions).toContain(stock.endpoint)
})

it('changes nothing else when it is installed', async () => {
  install(`${OLD}/old.tar.gz`)
  expect(occ('config:app:get', 'nemux_talk', 'installed_version')).toBe('0.0.1')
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
  const device = receiver.device()
  await bob.http.ocs('POST', '/apps/nemux_talk/api/v1/push', {
    body: { endpoint: device.endpoint, ...device.keys },
  })
  const { payload } = await device.take()
  await bob.http.ocs('POST', '/apps/nemux_talk/api/v1/push/activate', { body: { token: payload.token } })

  install(ARCHIVE)
  expect(occ('config:app:get', 'nemux_talk', 'installed_version')).not.toBe('0.0.1')
  expect(await snapshot()).toEqual(before)
  await stockStillWorks('After the update')
  expect((await device.take()).payload).toMatchObject({ t: 'message', body: 'After the update' })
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
