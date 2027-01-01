import { type Browser, expect, type Page, test } from '@playwright/test'
import { expectMedia, media, signIn, watchCalls } from '../support/browser'
import { Client, ROOT } from '../support/nextcloud'

/** Runs with peer connections, with the High Performance Backend, and through TURN only. */
const RELAY = process.env.NEMUX_RELAY_ONLY === '1'

let alice: Client
test.beforeAll(async () => {
  alice = await Client.login('alice')
})

async function open(browser: Browser, user: string, path: string): Promise<Page> {
  const context = await browser.newContext({ permissions: ['camera', 'microphone'] })
  await watchCalls(context, RELAY)
  const page = await context.newPage()
  await signIn(page, user, path)
  return page
}
const status = (page: Page) => page.getByTestId('call-status')
const close = (...pages: Page[]) => Promise.all(pages.map((page) => page.context().close()))

test('connects two people with sound and picture', async ({ browser }) => {
  const { token } = await alice.api.createOneToOne('bob')
  const [caller, callee] = [
    await open(browser, 'alice', `app/chat/${token}`),
    await open(browser, 'bob', 'app/chats'),
  ]
  await caller.getByTestId('call-video').click()
  await expect(callee.getByTestId('incoming-call')).toBeVisible({ timeout: 45_000 })
  await callee.getByTestId('accept-call').click()
  for (const page of [caller, callee])
    await expect(status(page)).toHaveAttribute('data-status', 'connected', { timeout: 45_000 })
  // Accepting does not turn on the camera.
  await expectMedia(caller, ['audio'])
  await expectMedia(callee, ['audio', 'video'])
  if (RELAY) expect((await media(callee)).relayed).toBe(true)

  await callee.getByTestId('toggle-video').click()
  await expectMedia(caller, ['video'])

  await callee.getByTestId('leave-call').click()
  await expect(callee.getByTestId('call')).toHaveCount(0)
  await expect(caller.getByTestId('tile').filter({ hasText: 'Bob Example' })).toHaveCount(0, {
    timeout: 30_000,
  })
  await caller.getByTestId('leave-call').click()
  await expect(caller.getByTestId('call')).toHaveCount(0)
  await close(caller, callee)
})

test('connects a group, also somebody who comes later', async ({ browser }) => {
  const { token } = await alice.api.createGroup('Group call')
  for (const name of ['bob', 'carol']) await alice.api.addParticipant(token, name, 'users')
  const pages = [
    await open(browser, 'alice', `app/chat/${token}`),
    await open(browser, 'bob', `app/chat/${token}`),
  ]
  for (const page of pages) await page.getByTestId('call-audio').click()
  await expectMedia(pages[0]!, ['audio'])
  const late = await open(browser, 'carol', `app/chat/${token}`)
  await late.getByTestId('call-video').click()
  await expect(late.getByTestId('tile')).toHaveCount(3, { timeout: 30_000 })
  await expectMedia(late, ['audio'])
  for (const page of pages) await expectMedia(page, ['video'])
  await close(...pages, late)
})

test('works together with the web client of Talk', async ({ browser }) => {
  const { token } = await alice.api.createOneToOne('carol')
  const talk = await open(browser, 'alice', 'app/chats')
  await talk.goto(`${ROOT}/index.php/call/${token}`)
  await talk.locator('.top-bar .join-call, header .join-call').first().click()
  await talk.locator('.media-settings .join-call, [role=dialog] .join-call').first().click()

  const nemux = await open(browser, 'carol', `app/chat/${token}`)
  await expect(nemux.getByTestId('call-video')).toBeVisible()
  await nemux.getByTestId('call-video').click()
  await expect(status(nemux)).toHaveAttribute('data-status', 'connected', { timeout: 45_000 })
  await expectMedia(nemux, ['audio'])
  await expectMedia(talk, ['audio', 'video'])
  await close(talk, nemux)
})

test('goes on without a microphone', async ({ browser }) => {
  const { token } = await alice.api.createOneToOne('bob')
  const page = await open(browser, 'alice', `app/chat/${token}`)
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', 'NotAllowedError'))
  })
  await page.getByTestId('call-audio').click()
  await expect(page.locator('.toast.error')).toContainText('microphone')
  await expect(status(page)).toHaveAttribute('data-status', 'waiting')
  await page.getByTestId('leave-call').click()
  await close(page)
})
