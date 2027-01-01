/** The names in apps/nextcloud-app/themes.json. "light", "dark" and "amoled" exist since alpha 1. */
export const BRAND_THEMES = [
  'system',
  'nextcloud',
  'dark',
  'graphite',
  'nord',
  'amoled',
  'forest',
  'lavender',
  'light',
  'enterprise',
] as const
export type BrandTheme = (typeof BRAND_THEMES)[number]

/**
 * Session bootstrap. Nemux Talk never sees a password: it runs on the same origin as
 * Nextcloud and uses the cookie session that Nextcloud's own login page created.
 */
export interface Branding {
  name: string
  organisation: string
  primaryColor: string
  /** Colours of the organisation that people are offered as accent colour. */
  accents: string[]
  /** Used until somebody chooses another one. */
  theme: BrandTheme
  welcomeTitle: string
  welcomeText: string
  footer: string
  supportUrl: string
  privacyUrl: string
  legalUrl: string
  logoUrl: string
}

/** What the administrator offers in Nemux Talk. Talk decides about everything else. */
export const defaultFeatures = {
  audioCalls: true,
  videoCalls: true,
  screenShare: true,
  push: true,
  previews: true,
  voiceMessages: true,
  sounds: true,
  userThemes: true,
}
export type Features = typeof defaultFeatures

export interface AppConfig {
  /** "app" when served by the nemux_talk Nextcloud app, "static" behind a reverse proxy. */
  mode: 'app' | 'static'
  /** Web root of Nextcloud without trailing slash, "" when it is installed at "/". */
  nextcloudRoot: string
  /** Path the PWA is served from, with trailing slash. This is also the service worker scope. */
  appBase: string
  /** True when Nextcloud is reachable without /index.php in its URLs. */
  frontController: boolean
  /** Accent colour of Nextcloud itself, "" when it is not known. */
  nextcloudColor: string
  branding: Branding
  features: Features
}

export const defaultBranding: Branding = {
  name: 'Nemux Talk',
  organisation: '',
  primaryColor: '#2f6bff',
  accents: [],
  theme: 'system',
  welcomeTitle: '',
  welcomeText: '',
  footer: '',
  supportUrl: '',
  privacyUrl: '',
  legalUrl: '',
  logoUrl: '',
}

const COLOR = /^#[0-9a-f]{6}$/i

function httpsUrl(value: unknown): string {
  if (typeof value !== 'string' || value === '') return ''
  try {
    const url = new URL(value)
    return url.protocol === 'https:' ? url.href : ''
  } catch {
    return ''
  }
}

/** Branding is configuration, never code: unknown keys are dropped and every value is checked. */
export function parseConfig(raw: unknown, fallbackBase: string): AppConfig {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const brand = (input.branding && typeof input.branding === 'object' ? input.branding : {}) as Record<
    string,
    unknown
  >
  const features = (input.features && typeof input.features === 'object' ? input.features : {}) as Record<
    string,
    unknown
  >
  const text = (value: unknown, fallback = '', length = 64) =>
    typeof value === 'string' && value.trim() !== '' ? value.trim().slice(0, length) : fallback
  const path = (value: unknown, fallback: string) =>
    typeof value === 'string' && /^(\/(?!\/)[^\\?#]*)?$/.test(value) ? value : fallback
  const base = path(input.appBase, fallbackBase) || fallbackBase
  const color = typeof brand.primaryColor === 'string' ? brand.primaryColor : ''
  return {
    mode: input.mode === 'app' ? 'app' : 'static',
    nextcloudRoot: path(input.nextcloudRoot, '').replace(/\/+$/, ''),
    appBase: base.endsWith('/') ? base : `${base}/`,
    frontController: input.frontController === true,
    nextcloudColor:
      typeof input.nextcloudColor === 'string' && COLOR.test(input.nextcloudColor)
        ? input.nextcloudColor
        : '',
    features: Object.fromEntries(
      Object.keys(defaultFeatures).map((name) => [name, features[name] !== false]),
    ) as Features,
    branding: {
      name: text(brand.name, defaultBranding.name),
      organisation: text(brand.organisation),
      primaryColor: COLOR.test(color) ? color : defaultBranding.primaryColor,
      accents:
        typeof brand.accents === 'string'
          ? brand.accents
              .split(',')
              .filter((item) => COLOR.test(item))
              .slice(0, 8)
          : [],
      theme: BRAND_THEMES.find((name) => name === brand.theme) ?? defaultBranding.theme,
      welcomeTitle: text(brand.welcomeTitle),
      welcomeText: text(brand.welcomeText, '', 500),
      footer: text(brand.footer, '', 200),
      supportUrl: httpsUrl(brand.supportUrl),
      privacyUrl: httpsUrl(brand.privacyUrl),
      legalUrl: httpsUrl(brand.legalUrl),
      logoUrl: path(brand.logoUrl, ''),
    },
  }
}

export class Session {
  private token = ''
  private pending: Promise<string> | null = null

  constructor(
    readonly config: AppConfig,
    private readonly fetcher: typeof fetch = (...args) => fetch(...args),
  ) {}

  /** URL of a non-OCS Nextcloud route. */
  url(path: string): string {
    return `${this.config.nextcloudRoot}${this.config.frontController ? '' : '/index.php'}${path}`
  }

  get requestToken(): string {
    return this.token
  }

  /** Uses the public core route /csrftoken, which only answers strict same-site requests. */
  refreshToken(): Promise<string> {
    this.pending ??= (async () => {
      try {
        const response = await this.fetcher(this.url('/csrftoken'), {
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        })
        if (!response.ok) throw new Error(`CSRF token request failed (${response.status})`)
        const body = (await response.json()) as { token?: unknown }
        if (typeof body.token !== 'string') throw new Error('CSRF token response is malformed')
        this.token = body.token
        return this.token
      } finally {
        this.pending = null
      }
    })()
    return this.pending
  }

  loginUrl(returnTo: string): string {
    return `${this.url('/login')}?redirect_url=${encodeURIComponent(returnTo)}`
  }

  logoutUrl(): string {
    return `${this.url('/logout')}?requesttoken=${encodeURIComponent(this.token)}`
  }
}
