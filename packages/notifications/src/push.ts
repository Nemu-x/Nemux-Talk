import { ApiError, type Capabilities } from '@nemux/talk-api'
import { type PushPreferences, saveDiagnostics } from './storage'

const BASE = '/apps/nemux_talk/api/v1/push'

/** The part of OcsClient that is needed here, so that the service worker can bring its own. */
export interface PushHttp {
  ocs<T>(method: string, route: string, options?: { body?: unknown }): Promise<{ data: T }>
}

export type PushSupport =
  | 'ok'
  | 'insecure'
  | 'no-service-worker'
  | 'no-push'
  | 'no-notifications'
  | 'needs-install'
  | 'root-scope'
  | 'server-disabled'

/** "pending" ends when the token that the server pushed has come back. */
export type PushState = 'unsupported' | 'denied' | 'off' | 'pending' | 'active'

export class PushError extends Error {
  constructor(readonly code: string) {
    super(code)
    this.name = 'PushError'
  }
}

export function base64UrlEncode(buffer: ArrayBuffer | null): string {
  if (!buffer) return ''
  const binary = String.fromCharCode(...new Uint8Array(buffer))
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export const isIos = (): boolean =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1)

export const isInstalled = (): boolean =>
  matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true

/**
 * A worker at "/" would control every app of the server. Nemux Talk then goes without a
 * worker, and without push, instead of taking over pages that are not its own.
 */
export function isIsolatedScope(appBase: string, nextcloudRoot: string): boolean {
  return (
    /^\/.+\/$/.test(appBase) && appBase !== `${nextcloudRoot}/` && appBase !== `${nextcloudRoot}/index.php/`
  )
}

/** Feature detection first, then what the administrator allows. */
export function detectSupport(capabilities: Capabilities, isolated: boolean): PushSupport {
  if (!window.isSecureContext) return 'insecure'
  if (!isolated) return 'root-scope'
  if (!('serviceWorker' in navigator)) return 'no-service-worker'
  if (isIos() && !isInstalled()) return 'needs-install'
  if (!('PushManager' in window)) return 'no-push'
  if (!('Notification' in window)) return 'no-notifications'
  return capabilities.push ? 'ok' : 'server-disabled'
}

/**
 * The subscription of this browser. It belongs to the service worker of Nemux Talk and is
 * stored by the nemux_talk app, so the one of Nextcloud's own web interface stays as it is.
 */
export class PushClient {
  constructor(private readonly http: PushHttp) {}

  /** Creates or confirms the subscription; safe to repeat at every start. */
  async register(
    registration: ServiceWorkerRegistration,
    preferences: Pick<PushPreferences, 'preview' | 'calls'>,
  ): Promise<'active' | 'pending'> {
    try {
      const key = (await this.http.ocs<{ publicKey: string }>('GET', BASE)).data.publicKey
      let subscription = await registration.pushManager.getSubscription()
      const usedKey = subscription?.options.applicationServerKey
      if (subscription && usedKey && base64UrlEncode(usedKey) !== key) {
        // The server has a new key, so this subscription can never be used again.
        await subscription.unsubscribe()
        subscription = null
      }
      const subscribe = () =>
        registration.pushManager.subscribe({ applicationServerKey: key, userVisibleOnly: true })
      subscription ??= await subscribe()
      let result: { active: boolean; sent: boolean }
      try {
        result = await this.save(subscription, preferences)
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 410) throw error
        // The push service has dropped it while the browser still believes in it.
        await subscription.unsubscribe()
        result = await this.save(await subscribe(), preferences)
      }
      const now = Date.now()
      await saveDiagnostics({ registeredAt: now, lastError: null, activatedAt: result.active ? now : null })
      if (!result.active && !result.sent) throw new PushError('push-service')
      return result.active ? 'active' : 'pending'
    } catch (error) {
      await saveDiagnostics({ lastError: describe(error) }).catch(() => undefined)
      throw error
    }
  }

  private async save(
    subscription: PushSubscription,
    preferences: Pick<PushPreferences, 'preview' | 'calls'>,
  ) {
    const { data } = await this.http.ocs<{ active: boolean; sent: boolean }>('POST', BASE, {
      body: {
        endpoint: subscription.endpoint,
        p256dh: base64UrlEncode(subscription.getKey('p256dh')),
        auth: base64UrlEncode(subscription.getKey('auth')),
        previews: preferences.preview,
        calls: preferences.calls,
      },
    })
    return data
  }

  async activate(token: string): Promise<void> {
    await this.http.ocs('POST', `${BASE}/activate`, { body: { token } })
  }

  /** Asks for a push and returns its id. It has arrived when the worker reports the same id. */
  async test(registration: ServiceWorkerRegistration): Promise<string> {
    const subscription = await registration.pushManager.getSubscription()
    if (!subscription) throw new PushError('no-subscription')
    const body = { endpoint: subscription.endpoint }
    return (await this.http.ocs<{ id: string }>('POST', `${BASE}/test`, { body })).data.id
  }

  async unregister(registration: ServiceWorkerRegistration | undefined): Promise<void> {
    const subscription = await registration?.pushManager?.getSubscription()
    if (subscription) {
      // Should the server not hear of it, the push service answers "gone" from now on, and
      // the server deletes the subscription by itself.
      await this.http
        .ocs('DELETE', BASE, { body: { endpoint: subscription.endpoint } })
        .catch(() => undefined)
      await subscription.unsubscribe()
    }
    await saveDiagnostics({
      registeredAt: null,
      activatedAt: null,
      testedAt: null,
      testId: null,
      lastError: null,
    }).catch(() => undefined)
  }
}

/** Error text for the settings. Must never contain the endpoint or key material. */
export function describe(error: unknown): string {
  if (error instanceof PushError) return error.code
  if (error instanceof ApiError) return `HTTP ${error.status}: ${error.message}`.slice(0, 120)
  return error instanceof Error ? error.name : 'unknown'
}
