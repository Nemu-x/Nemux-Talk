import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { APP, Client, occ, sql } from '../support/nextcloud'
import { type Device, PushReceiver } from '../support/push-receiver'

const ADMIN = '/index.php/apps/nemux_talk/admin'
const ICON = readFileSync('apps/web/public/icons/icon-512.png')

let admin: Client
let bob: Client
let receiver: PushReceiver

async function call(client: Client, method: string, path: string, body?: object, csrf = true) {
  const headers: Record<string, string> = csrf ? { requesttoken: await client.session.refreshToken() } : {}
  const json = body !== undefined && !(body instanceof FormData)
  if (json) headers['Content-Type'] = 'application/json'
  const response = await client.fetch(`${ADMIN}/${path}`, {
    method,
    headers,
    redirect: 'manual',
    body: json ? JSON.stringify(body) : (body as FormData | undefined),
  })
  const data = await response.json().catch(() => null)
  return { status: response.status, data: data as Record<string, never> & { values: Record<string, string> } }
}
const file = (name: string, content: BlobPart) => {
  const form = new FormData()
  form.append(name, new Blob([content]), 'file')
  return form
}
const config = async (client: Client) => {
  const page = await (await client.fetch(`${APP}app/chats`)).text()
  const text = /data-config="([^"]+)"/.exec(page)![1]!
  return JSON.parse(
    text.replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&'),
  )
}
const manifest = async () => (await bob.fetch(`${APP}app.webmanifest`)).json()

beforeAll(async () => {
  receiver = await new PushReceiver().start()
  ;[admin, bob] = await Promise.all([Client.login('admin'), Client.login('bob')])
})
afterAll(async () => {
  await call(admin, 'DELETE', 'branding')
  await receiver.stop()
})

describe('who may change something', () => {
  const routes: [string, string][] = [
    ['GET', 'status'],
    ['GET', 'export'],
    ['POST', 'push-test'],
    ['POST', 'features'],
    ['POST', 'branding'],
    ['DELETE', 'branding'],
    ['POST', 'images/icon'],
    ['DELETE', 'images/logo'],
    ['POST', 'import'],
  ]
  it.each(routes)('%s %s is only for administrators with a token', async (method, path) => {
    const body = method === 'POST' ? {} : undefined
    expect((await call(bob, method, path, body)).status).toBe(403)
    expect((await call(admin, method, path, body, false)).status).toBe(412)
    const stranger = await new Client().fetch(`${ADMIN}/${path}`, { method, redirect: 'manual' })
    expect(stranger.status).not.toBe(200)
  })

  it('is not decided by being the administrator of a group', async () => {
    occ('group:add', 'team')
    occ('group:adduser', 'team', 'carol')
    sql("INSERT INTO oc_group_admin (gid, uid) VALUES ('team', 'carol')")
    const carol = await Client.login('carol')
    for (const [method, path] of routes)
      expect((await call(carol, method, path, method === 'POST' ? {} : undefined)).status, path).toBe(403)
    // The settings exist for group administrators, but not with this section.
    const page = await (await carol.fetch('/index.php/settings/admin/nemux_talk')).text()
    expect(page).not.toContain('nemux-talk-admin')
    occ('group:delete', 'team')
  })

  it('changed nothing while it was refused', async () => {
    const { values } = (await call(admin, 'GET', 'export')).data
    expect(values.name).toBe('Nemux Talk')
    const attempt = { values: { name: 'Taken over' } }
    await call(bob, 'POST', 'branding', attempt)
    await call(admin, 'POST', 'branding', attempt, false)
    expect((await call(admin, 'GET', 'export')).data.values).toEqual(values)
  })
})

describe('branding', () => {
  it('reaches the page and the manifest, and never changes the identity of the app', async () => {
    const before = await manifest()
    const values = {
      name: 'Example Chat',
      shortName: 'Example',
      primaryColor: '#aa3300',
      backgroundColor: '#112233',
      theme: 'forest',
      accents: '#aa3300,#00AA11',
      welcomeTitle: 'Hello <b>you</b>',
      welcomeText: 'One\nTwo',
      legalUrl: 'https://example.com/legal',
    }
    const { status, data } = await call(admin, 'POST', 'branding', { values })
    expect(status).toBe(200)
    expect(data.values).toMatchObject(values)
    expect((await config(bob)).branding).toMatchObject(values)
    const after = await manifest()
    expect(after).toMatchObject({
      name: 'Example Chat',
      short_name: 'Example',
      theme_color: '#aa3300',
      background_color: '#112233',
    })
    expect((await config(bob)).nextcloudColor).toMatch(/^#[0-9a-f]{6}$/i)
    for (const key of ['id', 'scope', 'start_url']) expect(after[key]).toBe(before[key])
    const reset = await call(admin, 'POST', 'branding', { values: { theme: '', shortName: '' } })
    expect(reset.data.values).toMatchObject({ theme: 'system', shortName: '', name: 'Example Chat' })
  })

  it.each([
    [{ primaryColor: 'red;background:url(//x)' }, 'primaryColor'],
    [{ supportUrl: 'javascript:alert(1)' }, 'supportUrl'],
    [{ legalUrl: 'http://example.com' }, 'legalUrl'],
    [{ name: 'x'.repeat(65) }, 'name'],
    [{ name: 'a\u0000b' }, 'name'],
    [{ theme: 'hotdog' }, 'theme'],
    [{ theme: 'nextcloud-dark' }, 'theme'],
    [{ accents: '#aa3300;color:red' }, 'accents'],
    [{ accents: Array(9).fill('#aa3300').join() }, 'accents'],
    [{ css: 'body{}' }, 'css'],
    [{ name: 'Good', footer: ['x'] }, 'footer'],
  ])('refuses %j as a whole', async (values, field) => {
    const before = (await call(admin, 'GET', 'export')).data.values
    const { status, data } = await call(admin, 'POST', 'branding', { values })
    expect([status, data.field]).toEqual([400, field])
    expect((await call(admin, 'GET', 'export')).data.values).toEqual(before)
  })

  it('draws uploaded images anew, and keeps the icon and the logo apart', async () => {
    // Bytes after the end of the picture are how other content hides in an image.
    const marker = 'hidden-script-content'
    const { status, data } = await call(
      admin,
      'POST',
      'images/icon',
      file('icon', Buffer.concat([ICON, Buffer.from(marker)])),
    )
    expect(status).toBe(200)
    const images = (data as unknown as { images: Record<string, string> }).images
    expect(images.logo, 'without a logo the icon is used').toBe(images.icon)
    for (const icon of (await manifest()).icons) {
      const response = await bob.fetch(icon.src)
      const content = Buffer.from(await response.arrayBuffer())
      expect(response.headers.get('content-type')).toBe('image/png')
      expect(content.subarray(1, 4).toString()).toBe('PNG')
      expect(content.readUInt32BE(16)).toBe(Number(icon.sizes.split('x')[0]))
      expect(content.includes(marker)).toBe(false)
    }
    const logo = await call(admin, 'POST', 'images/logo', file('logo', ICON))
    expect((logo.data as unknown as { images: Record<string, string> }).images.logo).toContain('logo.png')
    expect((await config(bob)).branding.logoUrl).toContain('logo.png')
  })

  it('refuses what is not a harmless PNG', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
    const bomb = Buffer.from(ICON)
    bomb.writeUInt32BE(50_000, 16)
    bomb.writeUInt32BE(50_000, 20)
    const big = Buffer.concat([ICON, Buffer.alloc(3 * 1024 * 1024)])
    for (const content of [svg, 'GIF89a', ICON.subarray(0, 40), bomb, big]) {
      expect((await call(admin, 'POST', 'images/icon', file('icon', content))).status).toBe(400)
    }
    expect((await call(admin, 'POST', 'images/other', file('other', ICON))).status).toBe(404)
  })

  it('moves to another server with export and import', async () => {
    const exported = (await call(admin, 'GET', 'export')).data as unknown as {
      images: object
      values: Record<string, string>
    }
    expect(Object.keys(exported)).toEqual(['format', 'version', 'values', 'images'])
    expect(JSON.stringify(exported)).not.toMatch(/private|secret|token|password/i)
    expect((await call(admin, 'DELETE', 'branding')).data.values.name).toBe('Nemux Talk')
    expect((await manifest()).icons[0].src).toContain('/web/icons/')

    for (const broken of [
      '{',
      '[]',
      JSON.stringify({ ...exported, version: 3 }),
      JSON.stringify({ ...exported, version: '2' }),
      JSON.stringify({ ...exported, script: 'x' }),
      JSON.stringify({ ...exported, values: { ...exported.values, css: 'x' } }),
      JSON.stringify({ ...exported, images: { icon: 'PHN2Zz4=' } }),
      JSON.stringify({ ...exported, images: { icon: ['x'] } }),
    ]) {
      expect((await call(admin, 'POST', 'import', file('file', broken))).status).toBe(400)
    }
    expect((await manifest()).name, 'nothing of a broken file is used').toBe('Nemux Talk')

    const { status, data } = await call(admin, 'POST', 'import', file('file', JSON.stringify(exported)))
    expect(status).toBe(200)
    expect(data.values).toEqual(exported.values)
    expect((await manifest()).icons[0].src).toContain('/apps/nemux_talk/icons/icon-192.png')
  })

  it('reads the files of alpha 2', async () => {
    const values = { name: 'From alpha 2', primaryColor: '#123456', theme: 'amoled' }
    const old = { format: 'nemux-talk-branding', version: 1, values, images: {} }
    const { status, data } = await call(admin, 'POST', 'import', file('file', JSON.stringify(old)))
    expect(status).toBe(200)
    expect(data.values).toMatchObject({ ...values, accents: '' })
    for (const bad of [
      { theme: 'nextcloud-dark' },
      { primaryColor: '#123456;}body{display:none' },
      { accents: 'url(https://evil.example)' },
      { welcomeText: 'a\u0000b' },
    ]) {
      const broken = JSON.stringify({ ...old, values: { ...values, ...bad } })
      expect((await call(admin, 'POST', 'import', file('file', broken))).status, broken).toBe(400)
    }
    expect((await call(admin, 'GET', 'export')).data.values, 'the last good one stays').toEqual(data.values)
  })

  it('puts the theme into the page before the app runs, with the nonce of Nextcloud', async () => {
    await call(admin, 'POST', 'branding', { values: { theme: 'nord' } })
    const response = await bob.fetch(`${APP}app/chats`)
    const page = await response.text()
    const nonce = /<script nonce="([^"]+)">/.exec(page)?.[1]
    expect(response.headers.get('content-security-policy')).toContain(`'nonce-${nonce}'`)
    expect(page.match(/<script nonce="[^"]+">/g), 'one inline script').toHaveLength(1)
    const meta = /<meta name="nemux-themes" content="([^"]+)"/.exec(page)![1]!.replaceAll('&quot;', '"')
    expect(JSON.parse(meta)).toMatchObject({ theme: 'nord', choice: true })
    // As strict as a page of Nextcloud itself, and no script without the nonce.
    const scripts = (from: Response) =>
      (from.headers.get('content-security-policy')!.match(/script-src[^;]*/g) ?? []).map((rule) =>
        rule.replace(/'nonce-[^']+'/, 'nonce'),
      )
    expect(scripts(response).join()).not.toMatch(/'unsafe-inline'|'unsafe-eval'|https?:|\*/)
    expect(scripts(response)).toEqual(scripts(await bob.fetch('/index.php/settings/user')))
    expect(page.match(/<script(?![^>]* nonce=")/g)).toBeNull()
  })

  it('does not trust what was stored without the form', async () => {
    const evil = {
      primaryColor: '#aa3300;background:url(https://evil.example)',
      accents: '#aa3300,red;}</style><script>alert(1)</script>',
      theme: '"><script>alert(1)</script>',
      supportUrl: 'javascript:alert(1)',
    }
    const set = (name: string, value: string) => occ('config:app:set', 'nemux_talk', name, '--value', value)
    for (const [name, value] of Object.entries(evil)) set(name, value)
    const stored = async () => (await config(bob)).branding
    await expect.poll(async () => (await stored()).theme, { timeout: 8000, interval: 250 }).toBe('system')
    expect(await stored()).toMatchObject({ primaryColor: '#2f6bff', accents: '', supportUrl: '' })
    const pages = await Promise.all([
      bob.fetch(`${APP}app/chats`),
      bob.fetch(`${APP}app.webmanifest`),
      admin.fetch('/index.php/settings/admin/nemux_talk'),
    ])
    for (const page of pages) {
      expect(page.status).toBe(200)
      expect(await page.text()).not.toMatch(/alert\(1\)|evil\.example/)
    }
    await call(admin, 'DELETE', 'branding')
  })
})

describe('features', () => {
  it('reach the page', async () => {
    expect((await config(bob)).features).toMatchObject({ videoCalls: true, userThemes: true })
    const off = { features: { videoCalls: false, userThemes: false } }
    expect((await call(admin, 'POST', 'features', off)).status).toBe(200)
    expect((await config(bob)).features).toMatchObject({ videoCalls: false, userThemes: false, sounds: true })
    for (const features of [{ evil: true }, { sounds: 'no' }, 'x'])
      expect((await call(admin, 'POST', 'features', { features })).status).toBe(400)
    await call(admin, 'POST', 'features', { features: { videoCalls: true, userThemes: true } })
  })

  it('keep the text of messages out of every push', async () => {
    const device = await register(bob)
    const alice = await Client.login('alice')
    const { token } = await alice.api.createOneToOne('bob')
    await call(admin, 'POST', 'features', { features: { previews: false } })
    await alice.send(token, 'Nobody may read this')
    const { payload } = await device.take()
    expect(payload).toMatchObject({ t: 'message', room: token })
    expect(payload).not.toHaveProperty('title')
    expect(payload).not.toHaveProperty('body')
    await call(admin, 'POST', 'features', { features: { previews: true } })
  })
})

async function register(client: Client): Promise<Device> {
  const device = receiver.device()
  const route = '/apps/nemux_talk/api/v1/push'
  await client.http.ocs('POST', route, { body: { endpoint: device.endpoint, ...device.keys } })
  const { token } = (await device.take()).payload
  await client.http.ocs('POST', `${route}/activate`, { body: { token } })
  return device
}

describe('the report', () => {
  it('counts the delivery and holds nothing private', async () => {
    const device = await register(admin)
    const before = (await call(admin, 'GET', 'status')).data as unknown as Report
    expect(before.checks).toMatchObject({ talk: true, extensions: true, migrations: true })
    expect(before.versions.database).toBe(process.env.NEMUX_DB === 'mysql' ? 'mysql' : 'postgres')
    expect(before.push.devices).toBeGreaterThan(0)

    expect((await call(admin, 'POST', 'push-test')).data).toEqual({ devices: 1, sent: 1 })
    expect((await device.take()).payload).toMatchObject({ t: 'test' })
    device.answers.push({ status: 500 })
    expect((await call(admin, 'POST', 'push-test')).data).toEqual({ devices: 1, sent: 0 })
    const after = (await call(admin, 'GET', 'status')).data as unknown as Report
    expect(after.push.sent).toBe(before.push.sent! + 1)
    expect(after.push.repeated).toBe(before.push.repeated! + 1)
    expect(after.push.sent_at).toBeGreaterThan(0)
    const text = JSON.stringify(after)
    for (const secret of [device.endpoint, device.keys.auth, 'localhost', 'alice', 'bob'])
      expect(text).not.toContain(secret)
    await admin.http.ocs('DELETE', '/apps/nemux_talk/api/v1/push', { body: { endpoint: device.endpoint } })
  })

  it('sends the test to the administrator who asks, and to nobody else', async () => {
    const device = await register(bob)
    const body = { userId: 'bob', uid: 'bob', endpoint: device.endpoint }
    expect((await call(admin, 'POST', 'push-test', body)).data).toEqual({ devices: 0, sent: 0 })
    expect(await device.unseen()).toBe(0)
    await bob.http.ocs('DELETE', '/apps/nemux_talk/api/v1/push', { body: { endpoint: device.endpoint } })
  })

  it('knows when the background job ran', async () => {
    const id = sql("SELECT id FROM oc_jobs WHERE class LIKE '%NemuxTalk%DeliverJob'")
    occ('background-job:execute', '--force-execute', id)
    const { push } = (await call(admin, 'GET', 'status')).data as unknown as Report
    expect(push.job_at).toBeGreaterThan(Date.now() / 1000 - 60)
  })
})
interface Report {
  versions: Record<string, string>
  checks: Record<string, boolean>
  push: Record<string, number>
}
