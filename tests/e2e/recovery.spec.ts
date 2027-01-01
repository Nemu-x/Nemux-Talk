import { execFileSync } from 'node:child_process'
import { type Browser, expect, type Page, test } from '@playwright/test'
import { expectMedia, expectPlayback, expectSound, media, signIn, watchCalls } from '../support/browser'
import { Client, endCalls, sql } from '../support/nextcloud'

/**
 * What happens in real networks: a window stays open for hours, a server restarts, a session
 * is gone. In each case both sides have to hear each other, and not only one of them.
 */
const HPB = process.env.NEMUX_SERVICES === 'hpb'
const restart = (name: string) => execFileSync('docker', ['restart', name])
let alice: Client

test.beforeAll(async () => {
  alice = await Client.login('alice')
})
test.beforeEach(endCalls)
test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map((context) => context.close()))
})
test.setTimeout(240_000)

async function open(browser: Browser, user: string, path: string): Promise<Page> {
  const context = await browser.newContext({ permissions: ['camera', 'microphone'] })
  await watchCalls(context)
  const page = await context.newPage()
  await signIn(page, user, path)
  return page
}
async function windows(browser: Browser): Promise<[Page, Page]> {
  const { token } = await alice.api.createOneToOne('bob')
  const caller = await open(browser, 'alice', `app/chat/${token}`)
  await expect(caller.getByTestId('call-audio')).toBeVisible()
  return [caller, await open(browser, 'bob', 'app/chats')]
}
async function call(caller: Page, callee: Page): Promise<void> {
  await caller.getByTestId('call-audio').click()
  await callee.getByTestId('accept-call').click({ timeout: 60_000 })
  for (const page of [caller, callee]) {
    await expectSound(page)
    await expectPlayback(page)
  }
}
const close = (...pages: Page[]) => Promise.all(pages.map((page) => page.context().close()))

test('a window whose session the server has dropped can call', async ({ browser }) => {
  const [caller, callee] = await windows(browser)
  await expect.poll(() => sql('SELECT count(*) FROM oc_talk_sessions')).not.toBe('0')
  sql('DELETE FROM oc_talk_sessions')
  await call(caller, callee)
  await close(caller, callee)
})

test('a call ends when the browser of the other person is gone', async ({ browser }) => {
  const [caller, callee] = await windows(browser)
  await call(caller, callee)
  // Without its handlers for closing, like after a crash or an empty battery.
  await caller.close()
  await expect(callee.getByTestId('call-ended')).toHaveAttribute('data-reason', 'ended', { timeout: 75_000 })
  await close(caller, callee)
})

test('a window that was open while the signaling server restarted can call', async ({ browser }) => {
  test.skip(!HPB, 'needs the High Performance Backend')
  const [caller, callee] = await windows(browser)
  restart('nemux-signaling')
  await caller.waitForTimeout(10_000)
  await call(caller, callee)
  await close(caller, callee)
})

test('a call goes on after the media server has restarted', async ({ browser }) => {
  test.skip(!HPB, 'needs the High Performance Backend')
  const [caller, callee] = await windows(browser)
  await call(caller, callee)
  restart('nemux-janus')
  // Nothing arrives for some seconds, so old packets cannot pass the next check.
  await expect
    .poll(
      async () => {
        const before = (await media(caller)).audio
        await caller.waitForTimeout(1000)
        return (await media(caller)).audio - before
      },
      { timeout: 30_000 },
    )
    .toBeLessThanOrEqual(0)
  await expect
    .poll(
      async () => {
        const before = [await media(caller), await media(callee)]
        await caller.waitForTimeout(1000)
        const after = [await media(caller), await media(callee)]
        return after.every((item, index) => item.audio > before[index]!.audio)
      },
      { timeout: 90_000, message: 'sound in both directions again' },
    )
    .toBe(true)
  for (const page of [caller, callee]) await expectMedia(page, ['audio'])
  await close(caller, callee)
})
