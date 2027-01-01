/// <reference lib="webworker" />
import {
  buildNotification,
  isNew,
  isOver,
  loadPreferences,
  type NotificationData,
  parsePush,
  PushClient,
  type PushHttp,
  saveDiagnostics,
  texts,
} from '@nemux/notifications'
import { ApiError } from '@nemux/talk-api'

const worker = self as unknown as ServiceWorkerGlobalScope
const CACHE = `nemux-talk-shell-${__APP_VERSION__}-${__BUILD_COMMIT__}`
const CACHE_PREFIX = 'nemux-talk-shell-'
/** Only content addressed build output is cached; never API answers, pages or attachments. */
const STATIC_ASSET = /\/assets\/[\w.-]+-[\w-]{8}\.(?:js|css|woff2)$/

worker.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith(CACHE_PREFIX) && name !== CACHE) await caches.delete(name)
      }
      await worker.clients.claim()
    })(),
  )
})

worker.addEventListener('message', (event) => {
  if (event.origin !== worker.location.origin) return
  // The page asks for this only when no call is running and nothing is being sent.
  if ((event.data as { type?: string } | null)?.type === 'skip-waiting') void worker.skipWaiting()
})

worker.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== worker.location.origin) return
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => offlinePage()))
  } else if (STATIC_ASSET.test(url.pathname)) {
    event.respondWith(cacheFirst(request))
  }
})

async function cacheFirst(request: Request): Promise<Response> {
  const cache = await caches.open(CACHE)
  const hit = await cache.match(request)
  if (hit) return hit
  const response = await fetch(request)
  if (response.ok && response.type === 'basic') await cache.put(request, response.clone())
  return response
}

async function offlinePage(): Promise<Response> {
  const { locale } = await loadPreferences()
  const ru = locale.startsWith('ru')
  const title = ru ? 'Нет соединения' : 'You are offline'
  const text = ru
    ? 'Сообщения не хранятся на устройстве. Подключитесь к сети и попробуйте снова.'
    : 'Messages are not stored on this device. Connect to the network and try again.'
  const html = `<!doctype html><html lang="${ru ? 'ru' : 'en'}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>body{font:16px system-ui;display:grid;place-content:center;min-height:100dvh;margin:0;padding:24px;text-align:center;background:#0f1420;color:#e8ecf5}a{color:#7ea2ff;padding:12px}</style><h1>${title}</h1><p>${text}</p><a href="">${ru ? 'Повторить' : 'Try again'}</a>`
  return new Response(html, {
    status: 503,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
    },
  })
}

// --- Web Push

worker.addEventListener('push', (event) => {
  let raw: unknown = null
  try {
    raw = event.data?.json()
  } catch {
    // Not JSON, handled as unknown below.
  }
  event.waitUntil(handlePush(raw))
})

/** Requests with the cookie session of the browser. The header is Nextcloud's CSRF protection for OCS. */
const workerHttp = (root: string): PushHttp => ({
  async ocs<T>(method: string, route: string, options: { body?: unknown } = {}) {
    const response = await fetch(`${root}/ocs/v2.php${route}`, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'OCS-APIRequest': 'true' },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    })
    const body = (await response.json().catch(() => null)) as { ocs?: { data?: T } } | null
    if (!response.ok || body?.ocs?.data === undefined) throw new ApiError(response.status, 'Request failed')
    return { data: body.ocs.data }
  },
})

const windows = () => worker.clients.matchAll({ type: 'window' })

async function tell(message: object): Promise<void> {
  for (const client of await windows()) client.postMessage(message)
}

async function handlePush(raw: unknown): Promise<void> {
  const data = parsePush(raw)
  const preferences = await loadPreferences()
  const words = texts(preferences.locale)
  await saveDiagnostics({ lastPushAt: Date.now() }).catch(() => undefined)
  await closeWhere((item) => isOver(item.data as NotificationData | null))

  if (data.kind === 'activation') {
    const ok = await new PushClient(workerHttp(preferences.nextcloudRoot)).activate(data.token).then(
      () => true,
      () => false,
    )
    await saveDiagnostics(
      ok ? { activatedAt: Date.now(), lastError: null } : { lastError: 'activation-failed' },
    )
    await tell({ type: 'push-state' })
    return placeholder(ok ? words.activated : words.update)
  }
  if (data.kind === 'test') {
    await saveDiagnostics({ testedAt: Date.now(), testId: data.id })
    await tell({ type: 'push-state' })
    return worker.registration.showNotification(words.test, {
      body: words.testBody,
      tag: 'nemux-test',
      data: { url: 'app/settings#notifications' },
    })
  }
  if (data.kind === 'close') {
    await closeWhere((item) => item.tag === `call:${data.room}`)
    await tell({ type: 'push-received' })
    return placeholder(words.update)
  }
  if (data.kind === 'unknown' || !(await isNew(data.event.id).catch(() => true)))
    return placeholder(words.update)

  await tell({ type: 'push-received' })
  const { event } = data
  const { title, options } = buildNotification(event, preferences)
  const call = event.kind === 'call'
  const answers = await Promise.all((await windows()).map((client) => ask(client, event.room, call)))
  const reading = answers.includes('reading')
  // Two ringtones at once help nobody, so an open window that rings is enough.
  const quiet = { ...options, silent: true, vibrate: undefined }
  await worker.registration.showNotification(title, reading || answers.includes('ringing') ? quiet : options)
  // Browsers require a notification for every push, so it is shown and removed again.
  if (reading) await closeWhere((item) => item.tag === options.tag)
}

/** The address of a window client can be the one it was opened with, so the page is asked instead. */
function ask(client: WindowClient, room: string | null, call: boolean): Promise<string> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = (event) => resolve(String(event.data))
    setTimeout(() => resolve(''), 500)
    client.postMessage({ type: 'attention', room, call }, [port2])
  })
}

async function closeWhere(match: (item: Notification) => boolean): Promise<void> {
  for (const item of await worker.registration.getNotifications()) if (match(item)) item.close()
}

/** Keeps the subscription alive: browsers revoke it when a push shows nothing at all. */
async function placeholder(title: string): Promise<void> {
  await worker.registration.showNotification(title, { tag: 'nemux-status', silent: true })
  await new Promise((resolve) => setTimeout(resolve, 1000))
  await closeWhere((item) => item.tag === 'nemux-status')
}

worker.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const data = (event.notification.data ?? {}) as NotificationData
  if (event.action === 'dismiss') {
    event.waitUntil(tell({ type: 'call-dismissed', room: data.room }))
    return
  }
  const path = data.url ?? 'app/chats'
  event.waitUntil(
    (async () => {
      if (event.action === 'read' && (await markRead(data))) return
      // Only windows of this app: matchAll() leaves out pages that the worker does not control.
      const [client] = await windows()
      if (client) {
        await client.focus().catch(() => undefined)
        client.postMessage({ type: 'navigate', path: `/${path}` })
      } else {
        await worker.clients.openWindow(new URL(path, worker.registration.scope).href)
      }
    })(),
  )
})

/** The same request that the app sends when somebody opens the conversation. */
async function markRead({ room, owner }: NotificationData): Promise<boolean> {
  try {
    const preferences = await loadPreferences()
    // The notification can be older than the last change of the setting, or belong to somebody else.
    if (!room || !owner || !preferences.markRead || preferences.owner !== owner) return false
    const http = workerHttp(preferences.nextcloudRoot)
    const { data } = await http.ocs<{ id: string }>('GET', '/cloud/user')
    if (data.id !== owner) return false
    await http.ocs('POST', `/apps/spreed/api/v1/chat/${encodeURIComponent(room)}/read`)
    await tell({ type: 'push-received' })
    return true
  } catch {
    // Signed out or offline: the conversation opens instead, and the app says what is wrong.
    return false
  }
}

worker.addEventListener('notificationclose', (event) => {
  const data = (event.notification.data ?? {}) as NotificationData
  if (data.call) event.waitUntil(tell({ type: 'call-dismissed', room: data.room }))
})

worker.addEventListener('pushsubscriptionchange', (event) => {
  ;(event as ExtendableEvent).waitUntil(renew())
})

/** Without an open page the worker renews the subscription, but only for the person who wanted it. */
async function renew(): Promise<void> {
  await saveDiagnostics({ registeredAt: null, activatedAt: null, lastError: 'subscription-changed' })
  if ((await windows()).length > 0) return tell({ type: 'push-resubscribe' })
  const preferences = await loadPreferences()
  if (!preferences.owner) return
  const http = workerHttp(preferences.nextcloudRoot)
  try {
    const { data } = await http.ocs<{ id: string }>('GET', '/cloud/user')
    if (data.id === preferences.owner) await new PushClient(http).register(worker.registration, preferences)
  } catch {
    // Signed out or offline. The app repairs the subscription at its next start.
  }
}
