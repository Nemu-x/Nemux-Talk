import type { ServerCapabilities, TalkCapabilities } from '@nemux/shared'

export function parseCapabilities(data: unknown): ServerCapabilities {
  const root = (data ?? {}) as {
    version?: { string?: string }
    capabilities?: {
      spreed?: TalkCapabilities
      nemux_talk?: { push?: unknown }
      theming?: { name?: string; color?: string }
    }
  }
  const caps = root.capabilities ?? {}
  const talk = caps.spreed
  return {
    version: root.version?.string ?? '',
    talk:
      talk && Array.isArray(talk.features)
        ? { features: talk.features, config: talk.config ?? {}, version: talk.version }
        : null,
    push: Number(caps.nemux_talk?.push) || 0,
    theming: { name: caps.theming?.name, color: caps.theming?.color },
  }
}

export class Capabilities {
  constructor(readonly raw: ServerCapabilities) {}

  has(feature: string): boolean {
    return this.raw.talk?.features.includes(feature) ?? false
  }

  config<T>(section: string, key: string, fallback: T): T {
    const value = this.raw.talk?.config[section]?.[key]
    return value === undefined || value === null ? fallback : (value as T)
  }

  get callsEnabled(): boolean {
    return this.config('call', 'enabled', true)
  }

  get maxMessageLength(): number {
    return this.config('chat', 'max-length', 32_000)
  }

  get push(): boolean {
    return this.raw.push >= 1
  }
}
