import { type AppConfig, parseConfig, Session } from '@nemux/auth'
import { PushClient } from '@nemux/notifications'
import { type Capabilities, FilesApi, OcsClient, TalkApi } from '@nemux/talk-api'

export interface Services {
  config: AppConfig
  session: Session
  http: OcsClient
  api: TalkApi
  files: FilesApi
  push: PushClient
  capabilities: Capabilities
  user: { id: string; displayName: string }
}

let current: Services | null = null

export function services(): Services {
  if (!current) throw new Error('Services are not ready')
  return current
}

export function setServices(value: Services): void {
  current = value
}

/** Everything in front of "/app/" is the base path; the bundle itself may live elsewhere. */
export function detectBase(pathname: string): string {
  const index = pathname.indexOf('/app/')
  return index >= 0 ? pathname.slice(0, index + 1) : pathname.replace(/[^/]*$/, '')
}

export async function loadConfig(): Promise<AppConfig> {
  const base = detectBase(location.pathname)
  const embedded = document.getElementById('nemux-talk')?.dataset.config
  if (embedded) return parseConfig(JSON.parse(embedded), base)
  const response = await fetch(`${base}config.json`, { cache: 'no-store' }).catch(() => null)
  return parseConfig(response?.ok ? await response.json() : {}, base)
}

export async function connect(config: AppConfig, onUnauthorized: () => void): Promise<Services> {
  const session = new Session(config)
  const http = new OcsClient(session)
  http.on('unauthorized', onUnauthorized)
  await session.refreshToken()
  const api = new TalkApi(http)
  const [user, capabilities] = await Promise.all([api.currentUser(), api.capabilities()])
  const result: Services = {
    config,
    session,
    http,
    api,
    capabilities,
    user,
    files: new FilesApi(http, user.id, capabilities),
    push: new PushClient(http),
  }
  setServices(result)
  return result
}
