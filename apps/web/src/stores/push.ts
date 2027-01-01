import {
  clearStorage,
  defaultDiagnostics,
  defaultPreferences,
  detectSupport,
  isIsolatedScope,
  isOver,
  loadDiagnostics,
  loadPreferences,
  type NotificationData,
  type PushDiagnostics,
  PushError,
  type PushPreferences,
  type PushState,
  type PushSupport,
  savePreferences,
} from '@nemux/notifications'
import { ApiError } from '@nemux/talk-api'
import { defineStore } from 'pinia'
import { computed, ref, shallowRef, watch } from 'vue'
import { t } from '../i18n'
import { errorText } from '../lib/errors'
import { services } from '../lib/services'
import { router } from '../router'
import { useCall } from './call'
import { useRooms } from './rooms'
import { useSounds } from './sounds'
import { useUi } from './ui'

const ENABLED = 'nemux-talk:push'
const OFFER = 'nemux-talk:push-offer'
const TEST_TIMEOUT = 20_000

interface WorkerMessage {
  type?: string
  path?: string
  room?: string | null
  call?: boolean
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export const usePush = defineStore('push', () => {
  const support = ref<PushSupport>('no-push')
  const permission = ref<NotificationPermission>('default')
  const registration = shallowRef<ServiceWorkerRegistration>()
  const worker = ref<'none' | 'installing' | 'waiting' | 'active'>('none')
  const subscribed = ref(false)
  /** Holds the user id, so that a subscription never passes on to the next person who signs in. */
  const enabled = ref(false)
  /** Also until the start is over, so that no click gets lost in it. */
  const busy = ref(true)
  const offerDismissed = ref(localStorage.getItem(OFFER) === 'dismissed')
  const diagnostics = ref<PushDiagnostics>({ ...defaultDiagnostics })
  const preferences = ref<PushPreferences>({ ...defaultPreferences })

  /** Permission alone proves nothing: "active" needs the token that travelled by push. */
  const state = computed<PushState>(() => {
    if (support.value !== 'ok') return 'unsupported'
    if (permission.value === 'denied') return 'denied'
    if (!enabled.value) return 'off'
    return subscribed.value && diagnostics.value.activatedAt ? 'active' : 'pending'
  })
  const offer = computed(
    () =>
      !offerDismissed.value &&
      !enabled.value &&
      (support.value === 'needs-install' || (support.value === 'ok' && permission.value !== 'denied')),
  )

  const isolated = () => isIsolatedScope(services().config.appBase, services().config.nextcloudRoot)

  async function refresh(): Promise<void> {
    support.value = detectSupport(services().capabilities, isolated())
    permission.value = 'Notification' in window ? Notification.permission : 'denied'
    diagnostics.value = await loadDiagnostics()
    preferences.value = await loadPreferences()
    const current = registration.value
    worker.value = current?.waiting
      ? 'waiting'
      : current?.active
        ? 'active'
        : current?.installing
          ? 'installing'
          : 'none'
    subscribed.value = Boolean(await current?.pushManager?.getSubscription().catch(() => null))
  }

  function onMessage(event: MessageEvent): void {
    const data = event.data as WorkerMessage | null
    // The worker of alpha 2 is there until the person agrees to the update.
    if (data?.type === 'attention' || data?.type === 'is-reading') {
      const route = router.currentRoute.value
      // The app rings by itself while it is in front.
      const reading =
        document.hasFocus() && (data.call || (route.name === 'chat' && route.params.token === data.room))
      const ringing = data.call && useCall().incoming?.token === data.room && useSounds().isRinging()
      event.ports[0]?.postMessage(
        data.type === 'is-reading' ? reading : reading ? 'reading' : ringing ? 'ringing' : '',
      )
    }
    if (data?.type === 'navigate' && data.path?.startsWith('/app/')) void router.push(data.path)
    if (data?.type === 'call-dismissed' && useCall().incoming?.token === data.room) useCall().decline()
    if (data?.type === 'push-received') void useRooms().refresh()
    if (data?.type === 'push-state') void refresh()
    if (data?.type === 'push-resubscribe') void synchronise()
  }

  async function registerWorker(): Promise<void> {
    if (!('serviceWorker' in navigator) || !window.isSecureContext || !isolated()) return
    const { config } = services()
    const ui = useUi()
    // The scope ends at our own path, so the workers and caches of other apps stay untouched.
    const result = await navigator.serviceWorker.register(`${config.appBase}worker.js`, {
      scope: config.appBase,
      updateViaCache: 'none',
    })
    registration.value = result
    const ready = () => {
      if (result.waiting && navigator.serviceWorker.controller) ui.updateReady = true
      void refresh()
    }
    ready()
    result.addEventListener('updatefound', () => result.installing?.addEventListener('statechange', ready))
    navigator.serviceWorker.addEventListener('message', onMessage)
  }

  async function register(): Promise<void> {
    const current = registration.value
    if (!current) throw new PushError('no-service-worker')
    await navigator.serviceWorker.ready
    try {
      await services().push.register(current, await loadPreferences())
    } finally {
      await refresh()
    }
  }

  /** Runs at every start: renews expired subscriptions, changed keys and lost ones. */
  async function renew(): Promise<void> {
    await refresh()
    if (enabled.value && support.value === 'ok' && permission.value === 'granted') {
      await register().catch(() => undefined)
    }
  }
  const synchronise = () => exclusive(renew)

  const start = () =>
    exclusive(async () => {
      const { config } = services()
      const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
      await savePreferences({
        nextcloudRoot: config.nextcloudRoot,
        appName: config.branding.name,
        icon: icon ? new URL(icon.href).pathname + new URL(icon.href).search : '',
      }).catch(() => undefined)
      await registerWorker().catch(() => undefined)
      await close((data) => isOver(data))
      const owner = localStorage.getItem(ENABLED)
      enabled.value = owner === services().user.id
      if (owner !== null && !enabled.value) await disable()
      await renew()
    })

  const errorOf = (error: unknown) => {
    const code = error instanceof PushError || error instanceof ApiError ? error.message : ''
    return ['push-service', 'endpoint', 'disabled', 'no-service-worker'].includes(code)
      ? t(`settings.push.error.${code}`)
      : errorText(error)
  }

  /** One after the other, so that a setting changed meanwhile still reaches the server. */
  let queue = Promise.resolve()
  function exclusive(action: () => Promise<void>): Promise<void> {
    queue = queue.then(async () => {
      busy.value = true
      try {
        await action()
      } catch (error) {
        useUi().toast(errorOf(error), 'error')
      } finally {
        await refresh().catch(() => undefined)
        busy.value = false
      }
    })
    return queue
  }

  /** Must be called from a click, browsers ignore permission requests otherwise. */
  const enable = () =>
    exclusive(async () => {
      permission.value = await Notification.requestPermission()
      dismissOffer()
      if (permission.value !== 'granted') return
      const { id } = services().user
      enabled.value = true
      localStorage.setItem(ENABLED, id)
      await savePreferences({ owner: id })
      await register()
    })

  async function disable(): Promise<void> {
    enabled.value = false
    localStorage.removeItem(ENABLED)
    await savePreferences({ owner: '' }).catch(() => undefined)
    await services()
      .push.unregister(registration.value)
      .catch(() => undefined)
    await refresh()
  }

  /** Starts over with a new subscription and the newest worker. */
  const repair = () =>
    exclusive(async () => {
      await registration.value?.update().catch(() => undefined)
      await services().push.unregister(registration.value)
      await register()
    })

  /** Resolves to whether the push has arrived, which only the worker can tell. */
  async function test(): Promise<boolean> {
    let received = false
    await exclusive(async () => {
      if (!registration.value) throw new PushError('no-service-worker')
      const id = await services().push.test(registration.value)
      for (const end = Date.now() + TEST_TIMEOUT; !received && Date.now() < end; await wait(300)) {
        received = (await loadDiagnostics()).testId === id
      }
      useUi().toast(
        t(received ? 'settings.push.test.ok' : 'settings.push.test.lost'),
        received ? 'info' : 'error',
      )
    })
    return received
  }

  async function setPreference(patch: Partial<PushPreferences>): Promise<void> {
    await savePreferences(patch)
    preferences.value = await loadPreferences()
    // Previews and calls are decided by the server, before anything is sent.
    if (enabled.value && ('preview' in patch || 'calls' in patch)) await exclusive(register)
  }

  function dismissOffer(): void {
    offerDismissed.value = true
    localStorage.setItem(OFFER, 'dismissed')
  }

  /** What was read in the app does not need to stay in the notification centre. */
  const clear = (room: string) => close((data) => data.room === room)
  async function close(match: (data: NotificationData) => boolean): Promise<void> {
    const shown = (await registration.value?.getNotifications().catch(() => [])) ?? []
    for (const item of shown) if (match((item.data ?? {}) as NotificationData)) item.close()
  }
  // Answered, declined or over in this window: then the notification must not go on ringing.
  watch(
    () => useCall().incoming?.token,
    (now, before) => {
      if (before && before !== now) void close((data) => data.call === true && data.room === before)
    },
  )

  /** Removes everything this app stored in the browser, and nothing of other apps. */
  async function wipe(): Promise<void> {
    await disable()
    for (const name of await caches.keys()) if (name.startsWith('nemux-talk-')) await caches.delete(name)
    await clearStorage()
    for (const name of Object.keys(localStorage))
      if (name.startsWith('nemux-talk:')) localStorage.removeItem(name)
  }

  return {
    support, permission, registration, worker, subscribed, enabled, busy, diagnostics, preferences, state, offer,
    start, refresh, enable, disable, repair, test, setPreference, dismissOffer, clear, wipe,
  } // prettier-ignore
})
