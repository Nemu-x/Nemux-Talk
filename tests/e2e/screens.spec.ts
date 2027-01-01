import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { APP, signIn } from '../support/browser'
import { Client } from '../support/nextcloud'

/** Pictures for people to look at. Nothing is compared, so a new font breaks no build. */
const shots = 'build/screenshots'

test('takes pictures of the interface', async ({ page }) => {
  const [alice, bob, carol] = await Promise.all(['alice', 'bob', 'carol'].map((user) => Client.login(user)))
  const direct = (await carol!.api.createOneToOne('alice')).token
  await carol!.send(direct, 'Lunch at noon?')
  const { token } = await alice!.api.createGroup('Garden project')
  for (const user of ['bob', 'carol']) await alice!.api.addParticipant(token, user, 'users')
  await alice!.send(token, 'Good morning! Who can bring the **seeds**?')
  const question = await bob!.send(token, 'I can. Which ones do we still need?')
  await carol!.send(token, '- Tomatoes\n- Basil\n- Sunflowers')
  await alice!.send(token, 'Perfect, thank you @bob', question.id)
  await carol!.api.setReaction(token, question.id, '👍', true)

  await signIn(page, 'alice', `app/chat/${token}`)
  await expect(page.getByTestId('message').filter({ hasText: 'Sunflowers' })).toBeVisible()
  await page.getByTestId('file-input').setInputFiles({
    name: 'logo.png',
    mimeType: 'image/png',
    buffer: readFileSync('apps/web/public/icons/icon-512.png'),
  })
  await expect(page.getByAltText('logo.png')).toBeVisible()
  await carol!.send(token, 'See you on Saturday 🌻')
  await expect(page.getByTestId('message').filter({ hasText: 'Saturday' })).toBeVisible()

  const paths = {
    chat: `app/chat/${token}`,
    chats: 'app/chats',
    contacts: 'app/contacts',
    settings: 'app/settings',
  }
  const sizes = { desktop: { width: 1280, height: 800 }, phone: { width: 390, height: 844 } }
  for (const theme of ['light', 'dark']) {
    await page.goto(`${APP}app/settings`)
    await page.getByTestId('theme').selectOption(theme)
    for (const [size, viewport] of Object.entries(sizes)) {
      await page.setViewportSize(viewport)
      for (const [name, path] of Object.entries(paths)) {
        await page.goto(APP + path)
        await expect(page.locator('main')).toBeVisible()
        await page.waitForLoadState('load')
        await page.waitForTimeout(1200)
        if (name === 'chat') {
          await expect(page.getByTestId('message').filter({ hasText: 'Saturday' })).toBeInViewport()
        }
        await page.screenshot({ path: `${shots}/${size}-${theme}-${name}.png` })
      }
    }
  }
})
