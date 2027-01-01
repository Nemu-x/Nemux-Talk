import { type Browser, chromium, expect, firefox, type Page, test } from '@playwright/test'
import { expectPlayback, expectSound, signIn, watchCalls } from '../support/browser'
import { Client, endCalls } from '../support/nextcloud'

/** Two different browsers talk to each other, and each has to hear the other. */
let alice: Client
const browsers: Record<string, Browser> = {}
test.beforeEach(endCalls)
test.beforeAll(async () => {
  alice = await Client.login('alice')
  browsers.chromium = await chromium.launch({
    channel: 'chromium',
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  })
  browsers.firefox = await firefox.launch({
    firefoxUserPrefs: {
      'media.navigator.streams.fake': true,
      'media.navigator.permission.disabled': true,
      // Both sides run on one machine.
      'media.peerconnection.ice.loopback': true,
      'media.peerconnection.ice.obfuscate_host_addresses': false,
    },
  })
})
test.afterAll(() => Promise.all(Object.values(browsers).map((browser) => browser.close())))

async function open(browser: Browser, user: string, path: string): Promise<Page> {
  const isFirefox = browser.browserType().name() === 'firefox'
  const context = await browser.newContext({
    baseURL: 'http://localhost',
    ...(isFirefox ? {} : { permissions: ['camera', 'microphone'] }),
  })
  await watchCalls(context)
  const page = await context.newPage()
  await signIn(page, user, path)
  return page
}

for (const [from, to] of [
  ['chromium', 'firefox'],
  ['firefox', 'chromium'],
  ['firefox', 'firefox'],
] as const) {
  test(`${from} and ${to} hear each other`, async () => {
    const { token } = await alice.api.createOneToOne('bob')
    const caller = await open(browsers[from]!, 'alice', `app/chat/${token}`)
    const callee = await open(browsers[to]!, 'bob', 'app/chats')
    await caller.getByTestId('call-audio').click()
    await expect(callee.getByTestId('incoming-call')).toBeVisible({ timeout: 45_000 })
    await callee.getByTestId('accept-call').click()
    for (const page of [caller, callee]) {
      await expectSound(page)
      await expectPlayback(page)
    }
    await callee.getByTestId('leave-call').click()
    await expect(caller.getByTestId('call-ended')).toHaveAttribute('data-reason', 'ended')
    await Promise.all([caller, callee].map((page) => page.context().close()))
  })
}
