import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { signIn } from '../support/browser'
import { Client } from '../support/nextcloud'

test('sends a picture that the other person can see', async ({ page }) => {
  const bob = await Client.login('bob')
  const { token } = await bob.api.createOneToOne('alice')
  await signIn(page, 'alice', `app/chat/${token}`)
  const name = `picture-${Date.now()}.png`
  await page.getByTestId('file-input').setInputFiles({
    name,
    mimeType: 'image/png',
    buffer: readFileSync('apps/web/public/icons/icon-192.png'),
  })
  await expect(
    page.getByTestId('message').filter({ hasText: name }).or(page.getByAltText(name)).first(),
  ).toBeVisible()

  await expect
    .poll(async () => {
      const { messages } = await bob.api.history(token, { limit: 5, includeLast: true })
      return messages
        .flatMap((item) => Object.values(item.messageParameters))
        .find((item) => item.name === name)
    })
    .toMatchObject({ type: 'file', mimetype: 'image/png' })

  // The same name again: the first file stays, and both are sent.
  await page.getByTestId('file-input').setInputFiles({
    name,
    mimeType: 'image/png',
    buffer: readFileSync('apps/web/public/icons/icon-512.png'),
  })
  await expect
    .poll(async () => {
      const { messages } = await bob.api.history(token, { limit: 10, includeLast: true })
      const files = messages.flatMap((item) => Object.values(item.messageParameters))
      return new Set(files.filter((item) => item.type === 'file').map((item) => item.id)).size
    })
    .toBe(2)

  // The picture arrives after the messages and must not push the newest one out of sight.
  const last = `After the picture ${Date.now()}`
  await bob.send(token, last)
  await page.reload()
  await expect
    .poll(() =>
      page
        .getByAltText(name)
        .first()
        .evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBeGreaterThan(0)
  await expect(page.getByTestId('message').filter({ hasText: last })).toBeInViewport({ ratio: 1 })
})
