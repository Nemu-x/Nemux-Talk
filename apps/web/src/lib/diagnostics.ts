import type { ConnectionStats } from '@nemux/call-engine'
import { isInstalled } from '@nemux/notifications'
import { useCall } from '../stores/call'
import { usePush } from '../stores/push'
import { useRealtime } from '../stores/realtime'
import { services } from './services'

/**
 * A report that a person can hand to an administrator. Every value is picked here one by
 * one: no addresses, names, tokens, conversation ids, push endpoints or session descriptions.
 */
export interface Report {
  client: Record<string, string | boolean>
  permissions: Record<string, string>
  signaling: Record<string, string | boolean | number>
  push: Record<string, string | boolean>
  call: {
    status: string
    participants: number
    local: { kind: string; enabled: boolean; muted: boolean; state: string }[]
    remote: { kind: string; muted: boolean; state: string }[]
    connections: ConnectionStats[]
  } | null
  lastError: string
}

/** Only the name and the main version, as the rest can identify a person. */
export function browserName(agent: string): string {
  const known: [string, RegExp][] = [
    ['Edge', /Edg(?:A|iOS)?\/(\d+)/],
    ['Opera', /OPR\/(\d+)/],
    ['Firefox', /(?:Firefox|FxiOS)\/(\d+)/],
    ['Chrome', /(?:Chrome|CriOS)\/(\d+)/],
    ['Safari', /Version\/(\d+)[\d.]* (?:Mobile\/\w+ )?Safari/],
  ]
  for (const [name, pattern] of known) {
    const version = pattern.exec(agent)?.[1]
    if (version) return `${name} ${version}`
  }
  return 'unknown'
}
export function systemName(agent: string): string {
  if (/iPhone|iPad|iPod/.test(agent)) return 'iOS'
  return (
    ['Android', 'Windows', 'Macintosh', 'CrOS', 'Linux'].find((name) => agent.includes(name)) ?? 'unknown'
  )
}

async function permission(name: string): Promise<string> {
  try {
    return (await navigator.permissions.query({ name: name as PermissionName })).state
  } catch {
    return 'unknown'
  }
}

/** Messages of servers can hold anything, so what looks like an address or a secret goes. */
export const sanitize = (text: string): string =>
  text
    .replace(/\b[a-z][a-z\d+.-]*:\/\/\S+/gi, '[address]')
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, '[address]')
    .replace(/\b[\w+/=-]{24,}/g, '[…]')
    .slice(0, 200)

export async function report(): Promise<Report> {
  const { capabilities } = services()
  const [call, push, realtime] = [useCall(), usePush(), useRealtime()]
  const signaling = realtime.signaling
  const track = (item: MediaStreamTrack) => ({
    kind: item.kind,
    muted: item.muted,
    state: item.readyState,
  })
  return {
    client: {
      version: `${__APP_VERSION__} (${__BUILD_COMMIT__})`,
      browser: browserName(navigator.userAgent),
      system: systemName(navigator.userAgent),
      installed: isInstalled(),
      online: navigator.onLine,
      nextcloud: capabilities.raw.version ?? '',
      talk: capabilities.raw.talk?.version ?? '',
    },
    permissions: {
      microphone: await permission('microphone'),
      camera: await permission('camera'),
      notifications: push.permission,
    },
    signaling: {
      kind: signaling?.kind === 'external' ? 'High Performance Backend' : 'internal',
      media: signaling?.mcu ? 'High Performance Backend' : 'peer to peer',
      connected: realtime.state === 'connected',
      stunServers: signaling?.settings.stunservers?.length ?? 0,
      turnServers: signaling?.settings.turnservers?.length ?? 0,
    },
    push: {
      support: push.support,
      state: push.state,
      worker: push.worker,
      subscribed: push.subscribed,
      registered: push.diagnostics.registeredAt !== null,
      confirmed: push.diagnostics.activatedAt !== null,
      lastError: sanitize(push.diagnostics.lastError ?? ''),
    },
    call: call.engine
      ? {
          status: call.status,
          participants: call.participants.length,
          local: call.local.stream.getTracks().map((item) => ({ ...track(item), enabled: item.enabled })),
          remote: call.participants.flatMap((person) => person.stream?.getTracks().map(track) ?? []),
          connections: await call.engine.stats(),
        }
      : null,
    lastError: sanitize(call.lastError),
  }
}
