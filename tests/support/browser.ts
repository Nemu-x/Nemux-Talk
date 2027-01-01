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

/**
 * Measures what really arrives, and can forbid direct connections to prove that TURN works.
 * The loudness is taken from the decoded sound of every received track, so silence, a muted
 * sender or a connection without sound do not pass as audio.
 */
export async function watchCalls(context: BrowserContext, relayOnly = false): Promise<void> {
  await context.addInitScript((relay) => {
    const all: RTCPeerConnection[] = []
    const meters = new Map<string, { track: MediaStreamTrack; analyser: AnalyserNode }>()
    const energies = new Map<RTCPeerConnection, { energy: number; duration: number }>()
    let audio: AudioContext | null = null
    const Original = window.RTCPeerConnection
    window.RTCPeerConnection = class extends Original {
      constructor(config: RTCConfiguration = {}) {
        super(relay ? { ...config, iceTransportPolicy: 'relay' } : config)
        all.push(this)
      }
    }
    const meter = (track: MediaStreamTrack) => {
      let found = meters.get(track.id)
      if (!found) {
        audio ??= new AudioContext()
        const analyser = audio.createAnalyser()
        analyser.fftSize = 2048
        audio.createMediaStreamSource(new MediaStream([track])).connect(analyser)
        meters.set(track.id, (found = { track, analyser }))
      }
      const samples = new Float32Array(found.analyser.fftSize)
      found.analyser.getFloatTimeDomainData(samples)
      return Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length)
    }
    const opened: MediaStreamTrack[] = []
    const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const stream = await capture(constraints)
      opened.push(...stream.getTracks())
      return stream
    }
    Object.assign(window, {
      describeCalls: async () => {
        const track = (item: MediaStreamTrack | null) =>
          item &&
          `${item.kind} ${item.readyState}${item.enabled ? '' : ' disabled'}${item.muted ? ' muted' : ''}`
        return Promise.all(
          all.map(async (connection) => {
            const counters: Record<string, unknown>[] = []
            const report = await connection.getStats()
            report.forEach((item) => {
              if (['inbound-rtp', 'outbound-rtp'].includes(item.type))
                counters.push({
                  type: item.type,
                  kind: item.kind,
                  packets: item.packetsReceived ?? item.packetsSent,
                  energy: item.totalAudioEnergy,
                })
            })
            return {
              state: [connection.connectionState, connection.iceConnectionState, connection.signalingState],
              transceivers: connection.getTransceivers().map((item) => ({
                direction: [item.direction, item.currentDirection],
                sends: track(item.sender.track),
                receives: track(item.receiver.track),
                level: item.receiver.track.kind === 'audio' ? meter(item.receiver.track) : undefined,
              })),
              counters,
              context: audio?.state,
            }
          }),
        )
      },
      openTracks: () => opened.filter((track) => track.readyState === 'live').length,
      receivedMedia: async () => {
        const total = { audio: 0, video: 0, energy: 0, level: 0, relayed: false }
        for (const connection of all) {
          if (connection.connectionState !== 'connected') continue
          for (const { track } of connection.getReceivers())
            if (track.kind === 'audio' && track.readyState === 'live')
              total.level = Math.max(total.level, meter(track))
          const report = await connection.getStats()
          report.forEach((item) => {
            if (item.type === 'inbound-rtp' && item.kind === 'audio') {
              const now = { energy: item.totalAudioEnergy ?? 0, duration: item.totalSamplesDuration ?? 0 }
              const before = energies.get(connection) ?? now
              energies.set(connection, now)
              const duration = now.duration - before.duration
              // Firefox does not run an AudioContext on a machine without a sound card. The
              // energy of the decoded samples gives the same loudness, only over more time.
              if (audio?.state !== 'running' && duration > 0)
                total.level = Math.max(total.level, Math.sqrt((now.energy - before.energy) / duration))
              total.audio += item.packetsReceived
              total.energy += item.totalAudioEnergy ?? 0
            }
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
  /** Packets */
  audio: number
  /** Decoded frames */
  video: number
  energy: number
  /** Loudness of the decoded sound right now, 0 to 1 */
  level: number
  relayed: boolean
}
export const media = (page: Page): Promise<Media> =>
  page.evaluate(() => (window as unknown as { receivedMedia: () => Promise<Media> }).receivedMedia())

/** Cameras and microphones that the page still uses. */
export const openTracks = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as { openTracks: () => number }).openTracks())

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
  if (kinds.includes('audio')) await expectSound(page)
}

/** The test microphones beep, so the loudest of several samples counts. */
async function loudest(page: Page, samples = 15): Promise<number> {
  let level = 0
  for (let i = 0; i < samples; i++) {
    level = Math.max(level, (await media(page)).level)
    await page.waitForTimeout(100)
  }
  return level
}
export async function expectSound(page: Page): Promise<void> {
  try {
    await expect
      .poll(() => loudest(page), { timeout: 30_000, message: 'loudness of the received sound' })
      .toBeGreaterThan(0.005)
  } catch (error) {
    // Without this nobody can tell a dead connection from a muted or a silent one.
    const calls = await page.evaluate(() =>
      (window as unknown as { describeCalls: () => Promise<unknown> }).describeCalls(),
    )
    console.log(page.context().browser()?.browserType().name(), JSON.stringify(calls, null, 1))
    throw error
  }
}
export async function expectSilence(page: Page): Promise<void> {
  await expect
    .poll(() => loudest(page), { timeout: 30_000, message: 'silence after muting' })
    .toBeLessThan(0.001)
}

/** Sound can arrive and still not be heard: the element that plays it has to run, unmuted. */
export async function expectPlayback(page: Page): Promise<void> {
  const playing = () =>
    page.evaluate(
      () =>
        [...document.querySelectorAll('audio')].filter(
          (item) =>
            !item.paused &&
            !item.muted &&
            item.volume > 0 &&
            item.currentTime > 0 &&
            (item.srcObject as MediaStream | null)
              ?.getAudioTracks()
              .some((track) => track.readyState === 'live'),
        ).length,
    )
  await expect.poll(playing, { message: 'audio element that plays' }).toBeGreaterThan(0)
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
