import { mkdirSync, readFileSync } from 'node:fs'
import { type Browser, expect, type Page, test } from '@playwright/test'
import { APP, signIn } from '../support/browser'
import { Client, endCalls, ROOT } from '../support/nextcloud'

/**
 * Compares the interface with the pictures in tests/visual, which the same runner has made.
 * After a wanted change: start the Maintenance workflow, look at its new pictures, commit them.
 * Every picture also goes to build/screenshots, for people to look at.
 */
const SIZES = { desktop: { width: 1280, height: 800 }, phone: { width: 390, height: 844 } }

/** Times and moving pictures are different in every run. */
async function shot(page: Page, name: string): Promise<void> {
  await page.waitForLoadState('load')
  await page.waitForTimeout(700)
  mkdirSync('build/screenshots', { recursive: true })
  await page.screenshot({ path: `build/screenshots/${name}.png`, animations: 'disabled' })
  await expect.soft(page).toHaveScreenshot(`${name}.png`, {
    mask: [page.locator('time, video, .day, [role=timer]')],
    maxDiffPixelRatio: 0.015,
  })
}
async function both(page: Page, name: string): Promise<void> {
  const before = page.viewportSize()!
  for (const [size, viewport] of Object.entries(SIZES)) {
    await page.setViewportSize(viewport)
    await shot(page, `${name}-${size}`)
  }
  await page.setViewportSize(before)
}

let token: string
let alice: Client
test.beforeAll(async () => {
  const people = await Promise.all(['alice', 'bob', 'carol'].map((user) => Client.login(user)))
  const [, bob, carol] = people as [Client, Client, Client]
  alice = people[0]!
  // The list is sorted by the second of the last message, so every conversation gets its own one.
  const nextSecond = () => new Promise((resolve) => setTimeout(resolve, 1100))
  // The first question creates the conversations that Talk gives to everybody.
  await alice.api.rooms()
  await nextSecond()
  const direct = (await carol.api.createOneToOne('alice')).token
  await carol.send(direct, 'Lunch at noon?')
  await nextSecond()
  await bob.api.createOneToOne('alice').then((room) => bob.send(room.token, 'The report is ready'))
  await nextSecond()
  token = (await alice.api.createGroup('Garden project')).token
  for (const user of ['bob', 'carol']) await alice.api.addParticipant(token, user, 'users')
  await alice.send(token, 'Good morning! Who can bring the **seeds**?')
  const question = await bob.send(token, 'I can. Which ones do we still need?')
  await carol.send(token, '- Tomatoes\n- Basil\n- Sunflowers')
  await alice.send(token, 'Perfect, thank you @bob', question.id)
  await carol.api.setReaction(token, question.id, '👍', true)
})
test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map((context) => context.close()))
})

async function open(browser: Browser, user: string, path: string): Promise<Page> {
  const context = await browser.newContext({
    permissions: ['camera', 'microphone'],
    viewport: SIZES.desktop,
    locale: 'en-GB',
  })
  await context.addInitScript(() => localStorage.setItem('nemux-talk:push-offer', 'dismissed'))
  const page = await context.newPage()
  await signIn(page, user, path)
  return page
}

test('conversations and settings, light and dark', async ({ browser }) => {
  test.setTimeout(240_000)
  const page = await open(browser, 'alice', `app/chat/${token}`)
  await expect(page.getByTestId('message').filter({ hasText: 'Sunflowers' })).toBeVisible()
  await page.getByTestId('file-input').setInputFiles({
    name: 'logo.png',
    mimeType: 'image/png',
    buffer: readFileSync('apps/web/public/icons/icon-512.png'),
  })
  await expect(page.getByAltText('logo.png')).toBeVisible()
  for (const theme of ['light', 'dark']) {
    await page.setViewportSize(SIZES.desktop)
    await page.goto(`${APP}app/settings`)
    await page.getByTestId(`theme-${theme}`).check()
    for (const [name, path] of Object.entries({
      chat: `app/chat/${token}`,
      chats: 'app/chats',
      contacts: 'app/contacts',
      settings: 'app/settings',
      themes: 'app/settings#appearance',
      sounds: 'app/settings#sounds',
    })) {
      await page.goto('about:blank')
      await page.goto(APP + path)
      await expect(page.locator('main')).toBeVisible()
      if (name === 'chat') await expect(page.getByAltText('logo.png')).toBeInViewport()
      await both(page, `${name}-${theme}`)
    }
  }
})

test('every theme', async ({ browser }) => {
  test.setTimeout(240_000)
  const page = await open(browser, 'alice', 'app/settings')
  const names = ['graphite', 'nord', 'amoled', 'forest', 'lavender', 'enterprise', 'nextcloud']
  for (const name of names) {
    await page.goto(`${APP}app/settings`)
    await page.getByTestId(`theme-${name}`).check()
    await page.goto(`${APP}app/chat/${token}`)
    await expect(page.getByAltText('logo.png')).toBeInViewport()
    await shot(page, `theme-${name}`)
  }
  await page.goto(`${APP}app/settings#appearance`)
  await page.getByTestId('accent-custom').click()
  await page.getByTestId('color-hex').fill('#e8590c')
  await page.getByTestId('color-picker').scrollIntoViewIfNeeded()
  await shot(page, 'colour-picker')
})

test('a call that comes in and one with pictures', async ({ browser }) => {
  endCalls()
  const room = (await alice.api.createOneToOne('bob')).token
  const caller = await open(browser, 'alice', `app/chat/${room}`)
  const callee = await open(browser, 'bob', 'app/chats')
  await caller.getByTestId('call-video').click()
  await expect(callee.getByTestId('incoming-call')).toBeVisible({ timeout: 45_000 })
  await shot(caller, 'call-outgoing-desktop')
  await both(callee, 'call-incoming')
  await callee.getByTestId('accept-video').click()
  for (const page of [caller, callee])
    await expect(page.getByTestId('call-status')).toHaveAttribute('data-status', 'connected', {
      timeout: 45_000,
    })
  await expect(caller.locator('.toast')).toHaveCount(0, { timeout: 15_000 })
  // The quality is measured every few seconds, and the clock is running.
  await caller.waitForTimeout(5000)
  await caller.addStyleTag({
    content: '[data-testid=call-status], .quality { visibility: hidden !important }',
  })
  await both(caller, 'call-video')
  await callee.getByTestId('leave-call').click()
})

test('the page of the administrator', async ({ browser }) => {
  const page = await open(browser, 'admin', 'app/chats')
  await page.goto(`${ROOT}/index.php/settings/admin/nemux_talk`)
  const branding = page.locator('#nemux-branding')
  await expect(page.locator('[data-report=versions] dd').first()).toBeVisible()
  await branding.evaluate((element) => element.scrollIntoView())
  await page.screenshot({ path: 'build/screenshots/admin-branding.png' })
  const previews = await branding.locator('.screen:visible').all()
  expect(previews, 'desktop and phone, light and dark').toHaveLength(4)
  for (const [index, preview] of previews.entries())
    await expect
      .soft(preview)
      .toHaveScreenshot(`admin-preview-${index + 1}.png`, { maxDiffPixelRatio: 0.015 })
})
