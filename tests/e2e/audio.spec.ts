import { type Browser, expect, firefox, type Page, test } from '@playwright/test'
import { expectPlayback, expectSound, signIn, watchCalls } from '../support/browser'
import { Client } from '../support/nextcloud'

/** Two different browsers talk to each other, and each has to hear the other. */
let alice: Client
let other: Browser
test.beforeAll(async () => {
  alice = await Client.login('alice')
  other = await firefox.launch({
    firefoxUserPrefs: {
      'media.navigator.streams.fake': true,
      'media.navigator.permission.disabled': true,
      // Both sides run on one machine.
      'media.peerconnection.ice.loopback': true,
      'media.peerconnection.ice.obfuscate_host_addresses': false,
    },
  })
})
test.afterAll(() => other.close())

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
  test(`${from} and ${to} hear each other`, async ({ browser }) => {
    const pick = (name: string) => (name === 'firefox' ? other : browser)
    const { token } = await alice.api.createOneToOne('bob')
    const caller = await open(pick(from), 'alice', `app/chat/${token}`)
    const callee = await open(pick(to), 'bob', 'app/chats')
    await caller.getByTestId('call-audio').click()
    await expect(callee.getByTestId('incoming-call')).toBeVisible({ timeout: 45_000 })
    await callee.getByTestId('accept-call').click()
    for (const page of [caller, callee]) {
      await expectSound(page)
      await expectPlayback(page)
    }
    await callee.getByTestId('leave-call').click()
    await caller.getByTestId('leave-call').click()
    await Promise.all([caller, callee].map((page) => page.context().close()))
  })
}
