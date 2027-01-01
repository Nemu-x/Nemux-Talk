import { type Browser, expect, type Page, test } from '@playwright/test'
import {
  expectMedia,
  expectPlayback,
  expectSilence,
  expectSound,
  media,
  openTracks,
  signIn,
  sounds,
  watchCalls,
  watchSounds,
} from '../support/browser'
import { APP, Client, endCalls, ROOT, sql } from '../support/nextcloud'

/** Runs with peer connections, with the High Performance Backend, and through TURN only. */
const RELAY = process.env.NEMUX_RELAY_ONLY === '1'

let alice: Client
test.beforeEach(endCalls)
// A page that a failed test leaves behind would stay in the call.
test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map((context) => context.close()))
})

/** For people to look at, on a desktop and in the size of a phone. */
async function picture(page: Page, name: string): Promise<void> {
  const desktop = page.viewportSize()!
  await page.screenshot({ path: `build/screenshots/${name}-desktop.png` })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: `build/screenshots/${name}-phone.png` })
  await page.setViewportSize(desktop)
}

test.beforeAll(async () => {
  alice = await Client.login('alice')
})

async function open(browser: Browser, user: string, path: string): Promise<Page> {
  const context = await browser.newContext({ permissions: ['camera', 'microphone'] })
  await watchCalls(context, RELAY)
  await watchSounds(context)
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

  await picture(caller, 'call')
  // The one who stays is told, and nothing of the call goes on in secret.
  await callee.getByTestId('leave-call').click()
  await expect(callee.getByTestId('call')).toHaveCount(0)
  await expect(caller.getByTestId('call-ended')).toHaveAttribute('data-reason', 'ended')
  await expect(caller.getByTestId('call')).toHaveCount(0)
  await caller.screenshot({ path: 'build/screenshots/call-ended.png' })
  await expect(caller.getByTestId('call-ended')).toHaveCount(0)
  expect(await openTracks(caller)).toBe(0)
  await close(caller, callee)
})

test('connects a group, also somebody who comes later', async ({ browser }) => {
  const { token } = await alice.api.createGroup('Group call')
  for (const name of ['bob', 'carol']) await alice.api.addParticipant(token, name, 'users')
  const pages = [
    await open(browser, 'alice', `app/chat/${token}`),
    await open(browser, 'bob', `app/chat/${token}`),
  ]
  await pages[0]!.getByTestId('call-audio').click()
  await pages[1]!.getByTestId('accept-call').click({ timeout: 45_000 })
  await expectMedia(pages[0]!, ['audio'])
  const late = await open(browser, 'carol', `app/chat/${token}`)
  await late.getByTestId('accept-call').click()
  await expect(late.getByTestId('tile')).toHaveCount(3, { timeout: 30_000 })
  // The camera comes on during the call.
  await late.getByTestId('toggle-video').click()
  await expectMedia(late, ['audio'])
  for (const page of pages) await expectMedia(page, ['video'])

  // Somebody who leaves does not end a group call, not even for the last one.
  await late.getByTestId('leave-call').click()
  await expect(pages[0]!.getByTestId('tile')).toHaveCount(2)
  await expectSound(pages[0]!)
  await pages[1]!.getByTestId('leave-call').click()
  await expect(pages[0]!.getByTestId('tile')).toHaveCount(1)
  await pages[0]!.waitForTimeout(5000)
  await expect(status(pages[0]!)).toHaveAttribute('data-status', 'waiting')
  await close(...pages, late)
})

test('works together with the web client of Talk', async ({ browser }) => {
  const { token } = await alice.api.createOneToOne('carol')
  const talk = await open(browser, 'alice', 'app/chats')
  await talk.goto(`${ROOT}/index.php/call/${token}`)
  await talk.locator('.top-bar .join-call, header .join-call').first().click()
  await talk.locator('.media-settings .join-call, [role=dialog] .join-call').first().click()

  const nemux = await open(browser, 'carol', `app/chat/${token}`)
  await nemux.getByTestId('accept-video').click()
  await expect(status(nemux)).toHaveAttribute('data-status', 'connected', { timeout: 45_000 })
  await expectMedia(nemux, ['audio'])
  await expectMedia(talk, ['audio', 'video'])

  await talk.locator('.leave-call, #call_button, button.error').first().click()
  await expect(nemux.getByTestId('call-ended')).toHaveAttribute('data-reason', 'ended', { timeout: 30_000 })
  expect(await openTracks(nemux)).toBe(0)
  await close(talk, nemux)
})

/** Alice calls Bob without pictures, and they hear each other. */
async function voiceCall(browser: Browser): Promise<[Page, Page]> {
  const { token } = await alice.api.createOneToOne('bob')
  const caller = await open(browser, 'alice', `app/chat/${token}`)
  const callee = await open(browser, 'bob', 'app/chats')
  await caller.getByTestId('call-audio').click()
  await expect(status(caller)).toHaveAttribute('data-status', 'ringing')
  await expect(callee.getByTestId('incoming-call')).toBeVisible({ timeout: 45_000 })
  await callee.getByTestId('accept-call').click()
  for (const page of [caller, callee]) {
    await expectSound(page)
    await expectPlayback(page)
    await expect(status(page)).toHaveAttribute('data-status', 'connected')
  }
  return [caller, callee]
}

test('mutes, unmutes and changes the microphone', async ({ browser }) => {
  const [caller, callee] = await voiceCall(browser)
  await caller.getByTestId('toggle-audio').click()
  await expectSilence(callee)
  await expectSound(caller)
  await caller.getByTestId('toggle-audio').click()
  await expectSound(callee)

  await caller.getByTestId('call-minimize').click()
  await caller.getByTestId('nav-settings').click()
  const microphone = caller.getByTestId('microphone')
  await expect.poll(() => microphone.locator('option').count()).toBeGreaterThan(1)
  await microphone.selectOption({ index: (await microphone.locator('option').count()) - 1 })
  await expectSound(callee)

  // Closing the window asks first, and then hangs up.
  caller.once('dialog', (dialog) => void dialog.accept())
  await caller.close({ runBeforeUnload: true })
  await expect(callee.getByTestId('call-ended')).toHaveAttribute('data-reason', 'ended', { timeout: 20_000 })
  await close(caller, callee)
})

test('comes back after the network was gone for a moment', async ({ browser }) => {
  const [caller, callee] = await voiceCall(browser)
  await callee.context().setOffline(true)
  await callee.waitForTimeout(8000)
  await callee.context().setOffline(false)
  for (const page of [caller, callee]) {
    await expect(status(page)).toHaveAttribute('data-status', 'connected', { timeout: 45_000 })
    await expectSound(page)
  }
  await caller.getByTestId('leave-call').click()
  await expect(callee.getByTestId('call-ended')).toBeVisible()
  await close(caller, callee)
})

test('joins again when the server has dropped the session', async ({ browser }) => {
  const { token } = await alice.api.createOneToOne('bob')
  const page = await open(browser, 'alice', `app/chat/${token}`)
  await expect(page.getByTestId('call-audio')).toBeVisible()
  await expect.poll(() => sql('SELECT count(*) FROM oc_talk_sessions')).not.toBe('0')
  sql('DELETE FROM oc_talk_sessions')
  await page.getByTestId('call-audio').click()
  await expect(status(page)).toHaveAttribute('data-status', 'ringing')
  await expect(page.locator('.toast.error')).toHaveCount(0)
  await page.getByTestId('leave-call').click()
  await close(page)
})

test('stops ringing when the caller gives up, and can be declined', async ({ browser }) => {
  const { token } = await alice.api.createOneToOne('bob')
  const caller = await open(browser, 'alice', `app/chat/${token}`)
  const callee = await open(browser, 'bob', 'app/chats')
  // Browsers allow sound after the page was used once.
  await callee.locator('h1').first().click()
  await caller.getByTestId('call-audio').click()
  const incoming = callee.getByTestId('incoming-call')
  await expect(incoming).toBeVisible({ timeout: 45_000 })
  await expect(incoming).toBeFocused()
  await expect.poll(async () => (await sounds(callee)).length, { message: 'the ringtone' }).toBeGreaterThan(0)
  await picture(callee, 'incoming')
  await callee.waitForTimeout(5000)
  const rings = (await sounds(callee)).filter((item) => item.seconds > 2)
  for (const [index, ring] of rings.slice(1).entries())
    expect(ring.at - rings[index]!.at, 'one after the other, never two at once').toBeGreaterThan(3500)
  await caller.getByTestId('leave-call').click()
  await expect(incoming).toHaveCount(0)
  await expect(callee.locator('.toast')).toContainText('Missed call')
  const before = (await sounds(callee)).length
  await callee.waitForTimeout(5000)
  expect(await sounds(callee), 'silence after the call').toHaveLength(before)

  await caller.getByTestId('call-audio').click()
  await expect(incoming).toBeVisible({ timeout: 45_000 })
  await callee.getByTestId('decline-call').click()
  await expect(incoming).toHaveCount(0)
  await expect(status(caller)).toHaveAttribute('data-status', 'ringing')
  await caller.getByTestId('leave-call').click()
  await close(caller, callee)
})

test('goes on in a phone when somebody goes back', async ({ browser }) => {
  const { token } = await alice.api.createOneToOne('bob')
  const page = await open(browser, 'alice', 'app/chats')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${APP}app/chat/${token}`)
  await page.getByTestId('call-audio').click()
  await expect(status(page)).toHaveAttribute('data-status', 'ringing')
  await page.getByTestId('call-devices').click()
  await expect(page.getByTestId('call').getByTestId('microphone')).toBeVisible()
  await page.goBack()
  await expect(page.getByTestId('microphone'), 'first the list of devices closes').toHaveCount(0)
  await expect(page.getByTestId('call')).not.toHaveClass(/minimized/)
  await page.goBack()
  await expect(page.getByTestId('call')).toHaveClass(/minimized/)
  await expect(page.getByTestId('composer'), 'the conversation is there').toBeVisible()
  const [bar, back] = [page.getByTestId('call'), page.getByTestId('chat-back')]
  const [above, below] = [(await bar.boundingBox())!, (await back.boundingBox())!]
  expect(above.y + above.height, 'covers nothing').toBeLessThanOrEqual(below.y)
  await bar.getByRole('button').click()
  await page.getByTestId('leave-call').click()
  await expect(page.getByTestId('call')).toHaveCount(0)
  await expect(page).toHaveURL(new RegExp(`/app/chat/${token}$`))
  await close(page)
})

test('goes on without a microphone', async ({ browser }) => {
  const { token } = await alice.api.createOneToOne('bob')
  const page = await open(browser, 'alice', `app/chat/${token}`)
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', 'NotAllowedError'))
  })
  await page.getByTestId('call-audio').click()
  await expect(page.locator('.toast.error')).toContainText('microphone')
  await expect(status(page)).toHaveAttribute('data-status', 'ringing')
  await page.getByTestId('leave-call').click()
  await close(page)
})
