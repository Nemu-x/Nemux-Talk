import { expect, test } from '@playwright/test'
import { APP, overflow, paleTexts, signIn, sounds, watchSounds } from '../support/browser'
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
  await page.getByTestId('theme-amoled').check()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'amoled')
  await page.getByTestId('density-compact').check()
  await page.getByTestId('accent-custom').click()
  await page.getByTestId('color-hex').fill('#aa33cc')
  await expect(page.getByTestId('color-contrast')).toBeVisible()
  await page.getByTestId('language').selectOption('ru')
  await expect(page.getByRole('heading', { name: 'Настройки' })).toBeVisible()
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'amoled')
  await expect(page.locator('html')).toHaveAttribute('lang', /^ru/)
  await expect(page.locator('html')).toHaveAttribute('data-density', 'compact')
  const accent = () =>
    page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent'))
  expect(await accent()).toBe('#aa33cc')

  await page.getByTestId('reset-appearance').click()
  await expect(page.locator('html')).toHaveAttribute('data-density', 'comfortable')
  await expect(page.locator('html')).toHaveAttribute('data-theme', /^(light|dark)$/)
  expect(await accent()).not.toBe('#aa33cc')
  await expect(page.locator('html'), 'the language is no appearance').toHaveAttribute('lang', /^ru/)
})

test('has the colours of the theme before the app runs', async ({ page }) => {
  test.skip(Boolean(process.env.NEMUX_APP), 'the container has no page that is made for a person')
  await signIn(page, 'alice', 'app/settings')
  await page.getByTestId('theme-nord').check()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'nord')
  // Without the worker and without the app there is only the page itself.
  await page.route(/\/assets\/.*\.js$/, (route) => route.abort())
  await page.evaluate(async () => {
    for (const name of await caches.keys()) await caches.delete(name)
  })
  await page.goto(`${APP}app/chats`, { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.shell')).toHaveCount(0)
  await expect(page.locator('html')).toHaveAttribute('data-scheme', 'dark')
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(46, 52, 64)')
})

test('plays, mutes and remembers the sounds without telling anybody', async ({
  page,
  context,
  browserName,
}) => {
  await watchSounds(context)
  await signIn(page, 'alice', 'app/settings')
  const sent: string[] = []
  page.on('request', (request) => {
    if (request.method() !== 'GET') sent.push(`${request.method()} ${request.url()}`)
  })
  await page.getByTestId('profile-professional').check()
  // Firefox plays nothing on a machine without a sound card, like the ones of CI.
  const heard = async (count: number, gain: number) => {
    if (browserName === 'firefox') return
    await expect.poll(async () => (await sounds(page)).length).toBe(count)
    expect((await sounds(page)).at(-1)!.gain).toBeCloseTo(gain)
  }
  await heard(1, 0.8)
  await page.getByTestId('volume-messages').fill('0.2')
  await heard(2, 0.2)
  await page.getByTestId('play-mention').click()
  await heard(3, 0.2)
  await page.getByTestId('sounds-muted').check()
  expect(sent, 'a preview is only for this device').toEqual([])
  await page.reload()
  await expect(page.getByTestId('sounds-muted')).toBeChecked()
  await expect(page.getByTestId('profile-professional')).toBeChecked()
  await expect(page.getByTestId('volume-messages')).toHaveValue('0.2')
  await page.getByTestId('reset-sounds').click()
  await expect(page.getByTestId('profile-nemux')).toBeChecked()
  await expect(page.getByTestId('sounds-muted')).not.toBeChecked()
})

test('goes back to the place where somebody was', async ({ page, isMobile }) => {
  const line = (index: number) => `Line ${index} of ${started}`
  const started = Date.now()
  for (let index = 1; index <= 30; index++) await bob.send(token, line(index))
  await signIn(page, 'alice', `app/chats`)
  const room = page.getByTestId('room').filter({ hasText: 'Bob Example' })
  await room.click()
  await expect(page.getByTestId('message').filter({ hasText: line(30) })).toBeInViewport()
  const old = page.getByTestId('message').filter({ hasText: line(8) })
  await expect(room.locator('.badge'), 'read now').toHaveCount(0)
  // Like a person, who uses a wheel or a finger for it. WebKit cannot scroll to what it has not drawn yet.
  await expect(async () => {
    await old.evaluate((element) => {
      element.dispatchEvent(new WheelEvent('wheel', { bubbles: true }))
      element.closest('.entry')!.scrollIntoView({ block: 'center' })
    })
    await expect(page.getByTestId('to-bottom')).toBeVisible({ timeout: 500 })
    await expect(old).toBeInViewport({ timeout: 500 })
  }).toPass()
  await page.waitForTimeout(300)

  if (isMobile) {
    // Back closes what lies on top first.
    await page.getByTestId('attach').click()
    await expect(page.getByTestId('attach')).toHaveAttribute('aria-expanded', 'true')
    await page.goBack()
    await expect(page.getByTestId('attach')).toHaveAttribute('aria-expanded', 'false')
    await expect(page).toHaveURL(/\/app\/chat\//)
    await page.getByTestId('chat-back').click()
    await expect(page.getByTestId('chat-title')).toHaveCount(0)
  } else {
    await page.getByTestId('nav-calls').click()
    await page.getByTestId('nav-chats').click()
  }
  await room.click()
  await expect(old).toBeInViewport()
  // A new message is more important than the old place.
  await page.getByTestId(isMobile ? 'chat-back' : 'nav-chats').click()
  const news = `New at ${Date.now()}`
  await bob.send(token, news)
  await expect(room).toContainText(news, { timeout: 45_000 })
  await room.click()
  await expect(page.getByTestId('message').filter({ hasText: news })).toBeInViewport()
})

test('fits every screen', async ({ page }) => {
  await signIn(page, 'alice')
  for (const path of ['app/chats', `app/chat/${token}`, 'app/calls', 'app/contacts', 'app/settings']) {
    await page.goto(APP + path)
    await expect(page.locator('main')).toBeVisible()
    await page.waitForTimeout(300)
    expect(await overflow(page), path).toBeLessThanOrEqual(0)
  }
})

test('is readable in every theme', async ({ page }, { project }) => {
  test.skip(!['chromium', 'android'].includes(project.name), 'the colours are the same everywhere')
  test.slow()
  await bob.send(token, 'A **message** with a [link](https://example.com) for @alice')
  await signIn(page, 'alice', 'app/settings')
  const problems: string[] = []
  const names = await page
    .getByTestId('themes')
    .locator('input')
    .evaluateAll((items) => items.map((item) => (item as HTMLInputElement).value))
  expect(names).toHaveLength(11)
  for (const name of names.slice(1)) {
    await page.goto(`${APP}app/settings`)
    await page.getByTestId(`theme-${name}`).check()
    await page.waitForTimeout(250)
    const check = async (place: string) => {
      for (const text of await paleTexts(page)) problems.push(`${name}, ${place}: ${text}`)
      if ((await overflow(page)) > 0) problems.push(`${name}, ${place}: too wide`)
    }
    await check('settings')
    await page.goto(`${APP}app/chat/${token}`)
    await expect(page.getByTestId('message').last()).toBeVisible()
    await check('chat')
    await page.goto(`${APP}app/chats`)
    await expect(page.getByTestId('room').first()).toBeVisible()
    await check('chats')
  }
  expect(problems).toEqual([])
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

test('the organisation sets the default, and people decide as long as they may', async ({ browser }, {
  project,
}) => {
  test.skip(project.name !== 'chromium' || Boolean(process.env.NEMUX_APP), 'one browser is enough')
  const [office, home] = [await browser.newContext(), await browser.newContext()]
  const [page, person] = [await office.newPage(), await home.newPage()]
  await signIn(page, 'admin')
  await page.goto(`${ROOT}/index.php/settings/admin/nemux_talk`)
  const admin = page.locator('#nemux-talk-admin')
  const said = (text: string) => expect(admin.locator('[role=status]')).toHaveText(text)
  await admin.locator('[name=theme]').selectOption('lavender')
  await expect(admin.locator('.preview:visible')).toHaveCount(2)
  await admin.locator('[data-action=add-accent]').click()
  await admin.locator('[data-accents] [type=color]').fill('#aa3300')
  await admin.locator('button[type=submit]').click()
  await said('Saved')

  const theme = (name: string) => expect(person.locator('html')).toHaveAttribute('data-theme', name)
  await signIn(person, 'carol', 'app/settings')
  await theme('lavender')
  await person.getByTestId('accent-aa3300').click()
  await expect(person.getByTestId('accent-aa3300')).toHaveAttribute('aria-pressed', 'true')
  await person.getByTestId('theme-nord').check()
  await person.reload()
  await theme('nord')

  // Nextcloud draws the box itself and hides the real one.
  const allowed = admin.locator('[for=nemux-feature-userThemes]')
  await allowed.click()
  await expect
    .poll(async () => {
      await person.reload()
      return person.locator('html').getAttribute('data-theme')
    })
    .toBe('lavender')
  await expect(person.getByTestId('themes')).toHaveCount(0)
  await allowed.click()
  await expect
    .poll(async () => {
      await person.reload()
      return person.locator('html').getAttribute('data-theme')
    })
    .toBe('nord')

  // A branding moves with a file, and a strange file changes nothing.
  const download = page.waitForEvent('download')
  await admin.locator('[data-action=export]').click()
  const file = await (await download).path()
  page.on('dialog', (dialog) => void dialog.accept())
  await admin.locator('[data-action=reset]').click()
  await expect(admin.locator('[name=theme]')).toHaveValue('system')
  const upload = admin.locator('[data-upload=import]')
  await upload.setInputFiles({
    name: 'evil.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{"script":"alert(1)"}'),
  })
  await expect(admin.locator('[role=status]')).toContainText('not valid')
  await expect(admin.locator('[name=theme]')).toHaveValue('system')
  await upload.setInputFiles(file)
  await expect(admin.locator('[name=theme]')).toHaveValue('lavender')
  await expect(admin.locator('[name=accents]')).toHaveValue('#aa3300')
  await admin.locator('[data-action=reset]').click()
  await expect(admin.locator('[name=theme]')).toHaveValue('system')
  await office.close()
  await home.close()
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
