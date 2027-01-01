import { expect, type Page, test } from '@playwright/test'
import { APP, connectPush, notifications, SCOPE, signIn } from '../support/browser'
import { Client, ORIGIN, occ, ROOT, shell, STOCK_PUSH } from '../support/nextcloud'
import { type Device, PushReceiver } from '../support/push-receiver'

let receiver: PushReceiver
let alice: Client
let token: string

test.beforeAll(async () => {
  receiver = await new PushReceiver().start()
  alice = await Client.login('alice')
  token = (await alice.api.createOneToOne('bob')).token
})
test.afterAll(() => receiver.stop())

const state = (page: Page) => page.getByTestId('push-state')
const step = (page: Page, name: string) => page.locator(`[data-step=${name}]`)

async function enabled(page: Page): Promise<Device[]> {
  const devices = await connectPush(page, receiver)
  await signIn(page, 'bob', 'app/settings')
  await page.getByTestId('push-enable').click()
  await expect(state(page)).toHaveAttribute('data-state', 'active')
  return devices
}

/** Notifications come from the worker, so the page may be anywhere else. */
const elsewhere = (page: Page) => page.goto(`${APP}app/calls`)

test('offers notifications once and does not ask by itself', async ({ page, context }) => {
  await context.addInitScript(() => {
    const original = Notification.requestPermission.bind(Notification)
    Notification.requestPermission = (...args) => {
      sessionStorage.setItem('asked', 'yes')
      return original(...args)
    }
  })
  await signIn(page, 'bob')
  await expect(page.getByTestId('push-offer')).toBeVisible()
  expect(await page.evaluate(() => sessionStorage.getItem('asked'))).toBeNull()
  await page.getByTestId('push-offer-later').click()
  await page.reload()
  await expect(page.getByTestId('room').first()).toBeVisible()
  await expect(page.getByTestId('push-offer')).toHaveCount(0)
})

test('is active only after the push came back, and the test push arrives', async ({ page }) => {
  await enabled(page)
  for (const name of ['worker', 'permission', 'created', 'registered', 'activated']) {
    await expect(step(page, name), name).toHaveAttribute('data-done', 'true')
  }
  await expect(step(page, 'tested')).toHaveAttribute('data-done', 'false')
  await page.getByTestId('push-test').click()
  await expect(step(page, 'tested')).toHaveAttribute('data-done', 'true')
})

test('does not claim to work when the push service is out of reach', async ({ page }) => {
  await connectPush(page, receiver)
  await signIn(page, 'bob', 'app/settings')
  receiver.down = true
  await page.getByTestId('push-enable').click()
  await expect(step(page, 'registered')).toHaveAttribute('data-done', 'true')
  await expect(state(page)).toHaveAttribute('data-state', 'pending')
  receiver.down = false
  await page.getByTestId('push-repair').click()
  await expect(state(page)).toHaveAttribute('data-state', 'active')
})

test('says that notifications are blocked', async ({ page, context }) => {
  await context.addInitScript(() =>
    Object.defineProperty(Notification, 'permission', { get: () => 'denied' }),
  )
  await signIn(page, 'bob', 'app/settings')
  await expect(state(page)).toHaveAttribute('data-state', 'denied')
  await expect(page.getByTestId('push-enable')).toBeDisabled()
})

test('shows a message, and a click opens the conversation in the same window', async ({ page, context }) => {
  await enabled(page)
  await elsewhere(page)
  await alice.send(token, 'Lunch?')
  await expect
    .poll(() => notifications(page))
    .toEqual([
      expect.objectContaining({
        body: 'Lunch?',
        tag: `chat:${token}`,
        title: expect.stringContaining('Alice'),
      }),
    ])

  const worker = context.serviceWorkers().find((item) => item.url() === `${SCOPE}worker.js`)!
  await worker.evaluate(async () => {
    const scope = self as unknown as ServiceWorkerGlobalScope
    const [notification] = await scope.registration.getNotifications()
    const event = new NotificationEvent('notificationclick', { notification: notification! })
    // Only the browser may extend its own events, so the test waits by itself.
    let done: Promise<unknown> = Promise.resolve()
    Object.defineProperty(event, 'waitUntil', { value: (promise: Promise<unknown>) => (done = promise) })
    scope.dispatchEvent(event)
    await done
  })
  await expect(page).toHaveURL(new RegExp(`/app/chat/${token}$`))
  await expect(page.getByTestId('message').filter({ hasText: 'Lunch?' }).first()).toBeVisible()
  expect(context.pages()).toHaveLength(1)
  await expect.poll(() => notifications(page)).toEqual([])
})

test('hides the text when previews are off', async ({ page }) => {
  const devices = await enabled(page)
  const saved = page.waitForResponse(
    (response) => response.url().endsWith('/api/v1/push') && response.request().method() === 'POST',
  )
  await page.getByTestId('push-preview').uncheck()
  expect((await saved).ok()).toBe(true)
  await elsewhere(page)
  await alice.send(token, 'Confidential')
  await expect.poll(() => notifications(page)).toEqual([expect.objectContaining({ body: 'New message' })])
  expect(JSON.stringify(devices[0]!.received.at(-1)!.payload)).not.toContain('Confidential')
})

test('rings for a call and turns it into a missed one', async ({ page }) => {
  await enabled(page)
  // Another site in front: the worker has to do everything.
  await page.goto(`${ROOT}/index.php/settings/user`)
  await alice.api.joinRoom(token)
  await alice.api.joinCall(token, 3)
  await expect
    .poll(() => notifications(page))
    .toEqual([expect.objectContaining({ tag: `call:${token}`, requireInteraction: true })])
  await alice.api.leaveCall(token)
  await alice.api.leaveRoom(token)
  await expect
    .poll(() => notifications(page))
    .toEqual([expect.objectContaining({ tag: `call:${token}`, requireInteraction: false })])
})

test('marks a message as read only when that is switched on, and only for the same person', async ({
  page,
  context,
}) => {
  await enabled(page)
  const bob = await Client.login('bob')
  const unread = async () => (await bob.api.room(token)).unreadMessages
  const worker = context.serviceWorkers().find((item) => item.url() === `${SCOPE}worker.js`)!
  /** Returns the buttons that were there, and presses "Mark as read" anyway. */
  const press = (owner = '', session = '') =>
    worker.evaluate(
      async ([other, signedIn]) => {
        const scope = self as unknown as ServiceWorkerGlobalScope
        let [notification] = await scope.registration.getNotifications()
        const buttons = (notification as unknown as { actions: { action: string }[] }).actions
        if (other) {
          const { tag, data } = notification!
          await scope.registration.showNotification('Hello', { tag, data: { ...data, owner: other } })
          ;[notification] = await scope.registration.getNotifications()
        }
        const event = new NotificationEvent('notificationclick', {
          notification: notification!,
          action: 'read',
        })
        let done: Promise<unknown> = Promise.resolve()
        Object.defineProperty(event, 'waitUntil', { value: (promise: Promise<unknown>) => (done = promise) })
        // An open conversation would be read by the app itself. Here only the worker counts.
        const all = scope.clients.matchAll.bind(scope.clients)
        const opened: string[] = []
        scope.clients.matchAll = (async () => []) as typeof all
        scope.clients.openWindow = async (url) => {
          opened.push(String(url))
          return null
        }
        const request = scope.fetch
        if (signedIn)
          scope.fetch = async (input, init) =>
            String(input).endsWith('/cloud/user')
              ? Response.json({ ocs: { data: { id: signedIn } } })
              : request.call(scope, input, init)
        scope.dispatchEvent(event)
        await done
        scope.clients.matchAll = all
        scope.fetch = request
        return { buttons: buttons.map(({ action }) => action), opened: opened.length }
      },
      [owner, session] as const,
    )
  const receive = async (text: string) => {
    await elsewhere(page)
    await alice.send(token, text)
    await expect.poll(() => notifications(page)).toHaveLength(1)
    expect(await unread()).toBeGreaterThan(0)
  }

  await expect(page.getByTestId('push-markRead'), 'off at first').not.toBeChecked()
  await receive('Only a question')
  expect(await press(), 'the conversation opens instead').toEqual({ buttons: [], opened: 1 })
  expect(await unread()).toBeGreaterThan(0)

  await page.goto(`${APP}app/settings#notifications`)
  await page.getByTestId('push-markRead').check()
  await page.waitForTimeout(300)
  await receive('Another question')
  expect(await press('carol'), 'left from somebody else').toEqual({ buttons: ['read'], opened: 1 })
  expect(await unread()).toBeGreaterThan(0)

  await receive('One more question')
  expect(await press('', 'carol'), 'somebody else is signed in').toEqual({ buttons: ['read'], opened: 1 })
  expect(await unread()).toBeGreaterThan(0)

  await receive('The last question')
  expect(await press()).toEqual({ buttons: ['read'], opened: 0 })
  await expect.poll(unread).toBe(0)
  await expect(page, 'nothing opens').toHaveURL(/\/app\/calls$/)
  expect(await notifications(page)).toEqual([])
})

test('removes a ringing notification that is over', async ({ page, context }) => {
  await enabled(page)
  await elsewhere(page)
  const worker = context.serviceWorkers().find((item) => item.url() === `${SCOPE}worker.js`)!
  const leave = () =>
    worker.evaluate(async (room) => {
      const scope = self as unknown as ServiceWorkerGlobalScope
      const expires = Date.now() / 1000 - 600
      await scope.registration.showNotification('Old call', {
        tag: `call:${room}`,
        data: { call: true, room, expires },
      })
    }, token)
  await leave()
  await expect.poll(() => notifications(page)).toHaveLength(1)
  await page.reload()
  await expect.poll(() => notifications(page), 'the app removes it when it starts').toEqual([])
  await leave()
  await alice.send(token, 'Did you see my call?')
  await expect
    .poll(async () => (await notifications(page)).map((item) => item.tag), 'and so does any push')
    .toEqual([`chat:${token}`])
})

test('declining in the app also ends the notification', async ({ page }) => {
  await enabled(page)
  await page.goto(`${ROOT}/index.php/settings/user`)
  await alice.api.joinRoom(token)
  await alice.api.joinCall(token, 3)
  await expect
    .poll(async () => (await notifications(page)).map((item) => item.tag))
    .toEqual([`call:${token}`])
  await elsewhere(page)
  await page.getByTestId('decline-call').click()
  await expect.poll(() => notifications(page)).toEqual([])
  await alice.api.leaveCall(token)
  await alice.api.leaveRoom(token)
})

test('renews the subscription without a page, but only for the same person', async ({ page, context }) => {
  const devices = await enabled(page)
  const worker = context.serviceWorkers().find((item) => item.url() === `${SCOPE}worker.js`)!
  await page.goto(`${ROOT}/index.php/settings/user`)
  const fresh = receiver.device()
  const change = () =>
    worker.evaluate(
      async ([endpoint, p256dh, auth]) => {
        const scope = self as unknown as ServiceWorkerGlobalScope
        const bytes = (text: string) =>
          Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (char) => char.charCodeAt(0))
            .buffer
        PushManager.prototype.getSubscription = async () => null
        PushManager.prototype.subscribe = async () =>
          ({
            endpoint,
            getKey: (name: string) => bytes(name === 'auth' ? auth! : p256dh!),
          }) as unknown as PushSubscription
        const event = new ExtendableEvent('pushsubscriptionchange')
        let done: Promise<unknown> = Promise.resolve()
        Object.defineProperty(event, 'waitUntil', { value: (promise: Promise<unknown>) => (done = promise) })
        scope.dispatchEvent(event)
        await done
      },
      [fresh.endpoint, fresh.keys.p256dh, fresh.keys.auth],
    )
  await change()
  expect((await fresh.take()).payload).toMatchObject({ t: 'activation' })

  // Carol signs in to Nextcloud in the same browser. She has not asked for notifications.
  await context.clearCookies()
  await page.goto(`${ROOT}/index.php/login`)
  await page.locator('#user').fill('carol')
  await page.locator('#password').fill('nemux-test-password-1')
  await page.locator('button[type=submit]').first().click()
  await page.waitForURL((url) => !url.pathname.includes('/login'))
  await change()
  expect(await fresh.unseen()).toBe(0)
  expect(devices).toHaveLength(1)
})

test('does not pass a subscription on to the next account', async ({ page, context }) => {
  const devices = await enabled(page)
  await context.clearCookies()
  await signIn(page, 'carol', 'app/settings')
  await expect(state(page)).toHaveAttribute('data-state', 'off')
  await expect.poll(() => devices[0]!.gone).toBe(true)
})

test('ends with signing out', async ({ page }) => {
  const devices = await enabled(page)
  const before = devices[0]!.received.length
  await page.getByTestId('logout').click()
  await page.waitForURL(/\/login/)
  await alice.send(token, 'Nobody is here')
  await page.waitForTimeout(1500)
  expect(devices[0]!.received).toHaveLength(before)
})

test('updates the worker only when the person agrees', async ({ page }) => {
  await enabled(page)
  const file = 'custom_apps/nemux_talk/web/worker.js'
  shell(`cp ${file} /tmp/worker.js && echo '// changed' >> ${file}`)
  try {
    await page.evaluate(async (scope) => {
      await (await navigator.serviceWorker.getRegistration(scope))!.update()
    }, SCOPE)
    const banner = page.locator('.toast', { hasText: 'An update is ready' })
    await expect(banner).toBeVisible()
    await Promise.all([page.waitForEvent('load'), banner.getByRole('button').click()])
    await expect(banner).toHaveCount(0)
    await page.goto(`${APP}app/settings`)
    await expect(state(page), 'the subscription survives the update').toHaveAttribute('data-state', 'active')
  } finally {
    shell(`cp /tmp/worker.js ${file}`)
  }
})

test.describe('isolation', () => {
  /** What a browser holds for the whole server. Only tests look at it, the app never does. */
  const workers = (page: Page) =>
    page.evaluate(async () =>
      (await navigator.serviceWorker.getRegistrations())
        .map((item) => `${item.scope} ${(item.active ?? item.waiting ?? item.installing)?.scriptURL}`)
        .sort(),
    )

  test('leaves workers, caches, manifests and pages of other apps alone', async ({ page }) => {
    await connectPush(page, receiver)
    await signIn(page, 'bob')
    // Nextcloud registers the worker of its own notifications here. Before version 34 there is
    // none, but the one of the files app.
    const [place, script] = STOCK_PUSH
      ? ['settings/user', '/apps/notifications/service-worker.js']
      : ['apps/files/', '/preview-service-worker.js']
    await page.goto(`${ROOT}/index.php/${place}`)
    await page.waitForFunction(
      async (name) =>
        (await navigator.serviceWorker.getRegistrations()).some((item) =>
          item.active?.scriptURL.split('?')[0]!.endsWith(name),
        ),
      script,
    )
    const others = (await workers(page)).filter((item) => !item.includes('nemux_talk'))
    await page.evaluate(async () => {
      await (await caches.open('other-app-cache')).put('/other', new Response('kept'))
      localStorage.setItem('other-app', 'kept')
    })
    expect(others.length).toBeGreaterThan(0)
    const mine = `${SCOPE} ${SCOPE}worker.js`
    const expected = [...others, mine].sort()

    await page.goto(`${APP}app/settings`)
    await page.getByTestId('push-enable').click()
    await expect(state(page)).toHaveAttribute('data-state', 'active')
    expect(await workers(page), 'after turning on').toEqual(expected)

    await page.goto(`${ROOT}/index.php/settings/user`)
    expect(
      await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL ?? ''),
      'not controlled by Nemux Talk',
    ).not.toContain('nemux')
    const manifest = await page.locator('link[rel=manifest]').getAttribute('href')
    expect(manifest ?? '').not.toContain('nemux')

    occ('app:disable', 'nemux_talk')
    occ('app:enable', 'nemux_talk')
    await page.goto(`${APP}app/settings`)
    await expect(state(page), 'registers again').toHaveAttribute('data-state', 'active')
    expect(await workers(page), 'after disabling and enabling the app').toEqual(expected)

    await page.getByTestId('logout').click()
    await page.waitForURL(/\/login/)
    expect(await workers(page), 'after signing out').toEqual(expected)
    const kept = await page.evaluate(async () => [
      await (await caches.match('/other'))?.text(),
      localStorage.getItem('other-app'),
    ])
    // Nextcloud itself may clear the storage of its origin when somebody signs out.
    expect(kept[0] === undefined || kept[0] === 'kept').toBe(true)
  })

  test('stores only build files, and shows an offline page for its own path', async ({ page, context }) => {
    await signIn(page, 'bob', `app/chat/${token}`)
    await expect(page.getByTestId('message').first()).toBeVisible()
    await page.reload()
    await expect(page.getByTestId('message').first()).toBeVisible()
    const cached = await page.evaluate(async () => {
      const urls: string[] = []
      for (const name of await caches.keys()) {
        for (const request of await (await caches.open(name)).keys()) urls.push(new URL(request.url).pathname)
      }
      return urls
    })
    for (const path of cached.filter((item) => item.includes('nemux_talk')))
      expect(path).toMatch(/\/assets\/[^/]+$/)
    expect(cached.filter((item) => /ocs|remote\.php|avatar|preview/.test(item))).toEqual([])
    await context.setOffline(true)
    await page.goto(`${APP}app/chats`)
    await expect(page.getByRole('heading', { name: 'You are offline' })).toBeVisible()
    await context.setOffline(false)
  })

  test('needs no other server', async ({ page }) => {
    const foreign: string[] = []
    page.on('request', (request) => {
      if (/^https?:/.test(request.url()) && !request.url().startsWith(ORIGIN)) foreign.push(request.url())
    })
    await signIn(page, 'bob', `app/chat/${token}`)
    await expect(page.getByTestId('message').first()).toBeVisible()
    expect(foreign).toEqual([])
  })
})
