import { expect, test } from '@playwright/test'
import { APP, signIn } from '../support/browser'
import { Client, NEXTCLOUD, ROOT } from '../support/nextcloud'

/** Runs in every browser engine and in phone sizes. */
let bob: Client
let token: string

test.beforeAll(async () => {
  bob = await Client.login('bob')
  token = (await bob.api.createOneToOne('alice')).token
  // Talk adds the other person with the first message.
  await bob.send(token, 'First message')
})

test('leads through the login of Nextcloud back to the conversation', async ({ page, isMobile }) => {
  await signIn(page, 'alice', `app/chat/${token}`)
  await expect(page).toHaveURL(new RegExp(`/app/chat/${token}$`))
  await expect(page.getByTestId('chat-title')).toContainText('Bob Example')
  await expect(page.locator('#header'), 'no frame of Nextcloud').toHaveCount(0)
  // A chat uses the whole screen of a phone.
  await expect(page.getByRole('navigation').first()).toBeVisible({ visible: !isMobile })
})

test('sends and receives messages', async ({ page }) => {
  await signIn(page, 'alice', `app/chat/${token}`)
  const text = `Hello from the browser ${Date.now()}`
  await page.getByTestId('composer').fill(text)
  await page.getByTestId('send').click()
  const own = page.getByTestId('message').filter({ hasText: text })
  await expect(own).toHaveCount(1)
  await expect(page.getByTestId('outbox')).toHaveCount(0)

  const answer = `Answer <b>${Date.now()}</b>`
  await bob.send(token, answer)
  await expect(page.getByTestId('message').filter({ hasText: answer }), 'markup stays text').toHaveCount(1)
  await page.reload()
  await expect(page.getByTestId('message').filter({ hasText: text })).toHaveCount(1)
})

test('shows conversations and moves between them', async ({ page }) => {
  await signIn(page, 'alice')
  await bob.send(token, 'Newest message')
  const room = page.getByTestId('room').filter({ hasText: 'Bob Example' })
  await expect(room).toContainText('Newest message', { timeout: 45_000 })
  await room.click()
  await expect(page).toHaveURL(new RegExp(`/app/chat/${token}$`))
  await page.goBack()
  await expect(page).toHaveURL(/\/app\/chats$/)
  for (const name of ['Calls', 'Contacts', 'Settings']) {
    await page.getByRole('navigation').first().getByRole('link', { name }).click()
    await expect(page).toHaveURL(new RegExp(`/app/${name.toLowerCase()}$`))
  }
})

test('finds people', async ({ page }) => {
  await signIn(page, 'alice', 'app/contacts')
  await page.getByRole('searchbox').or(page.getByRole('textbox')).first().fill('Carol')
  await page.getByTestId('contact').filter({ hasText: 'Carol Example' }).click()
  await expect(page.getByTestId('chat-title')).toContainText('Carol Example')
})

test('remembers the appearance and speaks Russian', async ({ page }) => {
  await signIn(page, 'alice', 'app/settings')
  await page.getByTestId('theme').selectOption('amoled')
  await page.getByTestId('language').selectOption('ru')
  await expect(page.getByRole('heading', { name: 'Настройки' })).toBeVisible()
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'amoled')
  await expect(page.locator('html')).toHaveAttribute('lang', /^ru/)
})

test('fits every screen', async ({ page }) => {
  await signIn(page, 'alice')
  for (const path of ['app/chats', `app/chat/${token}`, 'app/calls', 'app/contacts', 'app/settings']) {
    await page.goto(APP + path)
    await expect(page.locator('main')).toBeVisible()
    await page.waitForTimeout(300)
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow, path).toBeLessThanOrEqual(0)
  }
})

test('stays signed in over many page loads', async ({ page }) => {
  await signIn(page, 'alice')
  // The browser asks for the worker and the manifest again while the next page is loading.
  for (let index = 0; index < 25; index++) {
    await page.goto(`${APP}app/${index % 2 ? 'calls' : 'contacts'}`)
    await expect(page.locator('main'), `page ${index}`).toBeVisible()
    await page.waitForTimeout(index * 20)
  }
})

test('signs out and forgets what it stored', async ({ page }) => {
  await signIn(page, 'alice', 'app/settings')
  await page.getByTestId('logout').click()
  await page.waitForURL(/\/login/)
  const left = await page.evaluate(() =>
    Object.keys(localStorage).filter((name) => name.startsWith('nemux-talk')),
  )
  expect(left).toEqual([])
  await page.goto(`${APP}app/chats`)
  await expect(page.locator('#user')).toBeVisible()
})

test('the administrator sees the state and changes the branding', async ({ page }, { project }) => {
  test.skip(project.name !== 'chromium' || Boolean(process.env.NEMUX_APP), 'one browser is enough')
  await signIn(page, 'admin')
  await page.goto(`${ROOT}/index.php/settings/admin/nemux_talk`)
  const admin = page.locator('#nemux-talk-admin')
  await expect(admin.locator('[data-report=checks] dd').first()).toHaveAttribute('data-state', 'ok')
  await expect(admin.locator('[data-report=versions]')).toContainText(`${NEXTCLOUD}.`)

  await page.screenshot({ path: 'build/screenshots/admin-overview.png' })
  await admin.locator('[name=name]').fill('Example Chat')
  await admin.locator('[name=primaryColor]').fill('#ffe600')
  await expect(admin.locator('.preview b').first()).toHaveText('Example Chat')
  await expect(admin.locator('.preview .button').first()).toHaveCSS('color', 'rgb(0, 0, 0)')
  await page.screenshot({ path: 'build/screenshots/admin.png', fullPage: true })
  await admin.locator('button[type=submit]').click()
  await expect(admin.locator('[role=status]')).toHaveText('Saved')
  await admin.locator('[data-action=connections]').click()
  await expect(admin.locator('[data-report=connections] dt')).toHaveCount(3, { timeout: 20_000 })

  await page.goto(`${APP}app/chats`)
  await expect(page).toHaveTitle(/Example Chat/)
  await page.goto(`${ROOT}/index.php/settings/admin/nemux_talk`)
  page.on('dialog', (dialog) => void dialog.accept())
  await admin.locator('[data-action=reset]').click()
  await expect(admin.locator('[name=name]')).toHaveValue('Nemux Talk')
})

test('leads back to Nextcloud and to its own Talk', async ({ page, isMobile }) => {
  await signIn(page, 'alice', 'app/settings')
  const prefix = isMobile ? 'open' : 'nav'
  await page.getByTestId(`${prefix}-officialTalk`).click()
  await expect(page).toHaveURL(new RegExp(`${ROOT}/(index.php/)?apps/spreed`))
  await page.goto(`${APP}app/settings`)
  await page.getByTestId(`${prefix}-nextcloud`).click()
  await expect(page.locator('#header')).toBeVisible()
  expect(new URL(page.url()).pathname.startsWith(APP)).toBe(false)
})
