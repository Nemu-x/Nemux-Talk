import { execFileSync } from 'node:child_process'
import { type Browser, expect, type Page, test } from '@playwright/test'
import { expectMedia, media, watchCalls } from '../support/browser'
import { Client, endCalls, occ, PASSWORD, ROOT } from '../support/nextcloud'

/**
 * The official web client of Talk on both sides, without, with and again without Nemux Talk
 * on the server. Runs on a server where Nemux Talk has never been installed.
 */
test.describe.configure({ mode: 'serial', retries: 0 })
test.setTimeout(240_000)
test.beforeEach(endCalls)
test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map((context) => context.close()))
})

async function join(browser: Browser, user: string, token: string): Promise<Page> {
  const context = await browser.newContext({ permissions: ['camera', 'microphone'] })
  await watchCalls(context)
  const page = await context.newPage()
  await page.goto(`${ROOT}/index.php/login?redirect_url=/index.php/call/${token}`)
  await page.locator('#user').fill(user)
  await page.locator('#password').fill(PASSWORD)
  await page.locator('button[type=submit]').first().click()
  await page.locator('.top-bar .join-call, header .join-call').first().click({ timeout: 45_000 })
  await page.locator('.media-settings .join-call, [role=dialog] .join-call').first().click()
  return page
}

async function callWorks(browser: Browser): Promise<void> {
  const alice = await Client.login('alice')
  const { token } = await alice.api.createOneToOne('carol')
  const pages = [await join(browser, 'alice', token), await join(browser, 'carol', token)]
  for (const page of pages) await expectMedia(page, ['audio'])
  // Hanging up on one side still stops the sound on the other one.
  await pages[0]!.locator('.leave-call, #call_button, button.error').first().click()
  await expect
    .poll(
      async () => {
        const before = (await media(pages[1]!)).audio
        await pages[1]!.waitForTimeout(1000)
        return (await media(pages[1]!)).audio - before
      },
      { timeout: 45_000 },
    )
    .toBeLessThanOrEqual(0)
}

test('calls of the official client work without Nemux Talk', async ({ browser }) => {
  expect(occ('app:list')).not.toContain('nemux_talk')
  await callWorks(browser)
})

test('they work the same after the installation', async ({ browser }) => {
  execFileSync('scripts/ci/nextcloud.sh', ['install', 'build/nemux_talk.tar.gz'], { stdio: 'inherit' })
  expect(occ('app:list', '--enabled')).toContain('nemux_talk')
  await callWorks(browser)
})

test('and after the removal', async ({ browser }) => {
  occ('app:remove', 'nemux_talk')
  await callWorks(browser)
})
