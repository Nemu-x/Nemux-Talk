import type { BrowserContext, Page } from '@playwright/test'
import { expect } from '@playwright/test'
import { APP, ORIGIN, PASSWORD } from './nextcloud'
import type { Device, PushReceiver } from './push-receiver'

export { APP }
export const SCOPE = ORIGIN + APP

/** Opens a page of Nemux Talk and signs in on the page of Nextcloud it leads to. */
export async function signIn(page: Page, user: string, path = 'app/chats'): Promise<void> {
  await page.goto(APP + path)
  await page.locator('#user').fill(user)
  await page.locator('#password').fill(PASSWORD)
  await page.locator('button[type=submit]').first().click()
  await page.waitForURL((url) => url.pathname.startsWith(APP))
  await expect(page.locator('.shell')).toBeVisible()
}

/** Counts what really arrives, and can forbid direct connections to prove that TURN works. */
export async function watchCalls(context: BrowserContext, relayOnly = false): Promise<void> {
  await context.addInitScript((relay) => {
    const all: RTCPeerConnection[] = []
    const Original = window.RTCPeerConnection
    window.RTCPeerConnection = class extends Original {
      constructor(config: RTCConfiguration = {}) {
        super(relay ? { ...config, iceTransportPolicy: 'relay' } : config)
        all.push(this)
      }
    }
    Object.assign(window, {
      receivedMedia: async () => {
        const total = { audio: 0, video: 0, relayed: false }
        for (const connection of all) {
          if (connection.connectionState !== 'connected') continue
          const report = await connection.getStats()
          report.forEach((item) => {
            if (item.type === 'inbound-rtp' && item.kind === 'audio') total.audio += item.packetsReceived
            if (item.type === 'inbound-rtp' && item.kind === 'video') total.video += item.framesDecoded ?? 0
            if (item.type === 'candidate-pair' && item.nominated && item.state === 'succeeded') {
              total.relayed ||= report.get(item.localCandidateId)?.candidateType === 'relay'
            }
          })
        }
        return total
      },
    })
  }, relayOnly)
}

export interface Media {
  audio: number
  video: number
  relayed: boolean
}
export const media = (page: Page): Promise<Media> =>
  page.evaluate(() => (window as unknown as { receivedMedia: () => Promise<Media> }).receivedMedia())

/** Media flows when the counters keep growing, not when a connection claims to exist. */
export async function expectMedia(page: Page, kinds: ('audio' | 'video')[]): Promise<void> {
  for (const kind of kinds) {
    await expect
      .poll(async () => (await media(page))[kind], { timeout: 45_000, message: kind })
      .toBeGreaterThan(5)
    const before = (await media(page))[kind]
    await expect
      .poll(async () => (await media(page))[kind], { message: `more ${kind}` })
      .toBeGreaterThan(before + 10)
  }
}

/**
 * Replaces the push service and the decryption of the browser, and nothing else: the page
 * gets a subscription of the receiver, and what the server sends there goes to the real
 * service worker as a push event. Returns the devices that the browser has created.
 */
export async function connectPush(page: Page, receiver: PushReceiver): Promise<Device[]> {
  const context = page.context()
  await context.grantPermissions(['notifications'], { origin: ORIGIN })
  const devices: Device[] = []
  const cdp = await context.newCDPSession(page)
  let registrationId = ''
  cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
    for (const item of registrations)
      if (item.scopeURL === SCOPE && !item.isDeleted) registrationId = item.registrationId
  })
  await cdp.send('ServiceWorker.enable')

  await context.exposeFunction('createDevice', () => {
    const device = receiver.device()
    device.onPush = ({ payload }) =>
      void cdp
        .send('ServiceWorker.deliverPushMessage', {
          origin: ORIGIN,
          registrationId,
          data: JSON.stringify(payload),
        })
        .catch(() => undefined)
    devices.push(device)
    return { endpoint: device.endpoint, ...device.keys }
  })
  await context.exposeFunction('dropDevice', (endpoint: string) => {
    const device = devices.find((item) => item.endpoint === endpoint)
    if (device) device.gone = true
  })
  await context.addInitScript((scope) => {
    interface Stored {
      endpoint: string
      p256dh: string
      auth: string
      key: string
    }
    const tools = window as unknown as {
      createDevice(): Promise<Omit<Stored, 'key'>>
      dropDevice(endpoint: string): Promise<void>
    }
    const STORE = 'test-push-subscription'
    const bytes = (text: string) =>
      Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (char) => char.charCodeAt(0)).buffer
    const subscription = (data: Stored) =>
      ({
        endpoint: data.endpoint,
        options: { applicationServerKey: bytes(data.key), userVisibleOnly: true },
        getKey: (name: 'p256dh' | 'auth') => bytes(data[name]),
        unsubscribe: async () => {
          localStorage.removeItem(STORE)
          await tools.dropDevice(data.endpoint)
          return true
        },
      }) as unknown as PushSubscription
    const getSubscription = async () => {
      const stored = localStorage.getItem(STORE)
      return stored ? subscription(JSON.parse(stored)) : null
    }
    const subscribe = async (options?: PushSubscriptionOptionsInit) => {
      const data = { ...(await tools.createDevice()), key: String(options?.applicationServerKey) }
      localStorage.setItem(STORE, JSON.stringify(data))
      return subscription(data)
    }
    // Only the worker of Nemux Talk. Nextcloud subscribes its own one on its own pages.
    const original = Object.getOwnPropertyDescriptor(ServiceWorkerRegistration.prototype, 'pushManager')!
    Object.defineProperty(ServiceWorkerRegistration.prototype, 'pushManager', {
      get(this: ServiceWorkerRegistration) {
        return this.scope === scope ? { getSubscription, subscribe } : original.get!.call(this)
      },
    })
  }, SCOPE)
  return devices
}

/** What the notification centre of the system would show for Nemux Talk. */
export const notifications = (page: Page) =>
  page.evaluate(async (scope) => {
    const registration = await navigator.serviceWorker.getRegistration(scope)
    const items = (await registration?.getNotifications()) ?? []
    return items.map(({ title, body, tag, requireInteraction }) => ({ title, body, tag, requireInteraction }))
  }, SCOPE)
