import { BRAND_THEMES, type BrandTheme, defaultBranding } from '@nemux/auth'
import type { DevicePreferences } from '@nemux/call-engine'
import { savePreferences } from '@nemux/notifications'
import { defineStore } from 'pinia'
import { computed, reactive, ref, watch, watchEffect } from 'vue'
import { direction, hourCycle, languagePreference, locale } from '../i18n'
import { defaultSounds, readSounds, type SoundSettings } from '../lib/sounds'
import { HEX, palette, paletteOf, tokens } from '../lib/theme'

/** Appearance and device choices. Nothing in here identifies a person or grants access. */
const KEY = 'nemux-talk:settings'

export const DENSITIES = ['compact', 'comfortable', 'spacious'] as const
export const BUBBLES = ['round', 'soft', 'square'] as const
export const AVATARS = ['small', 'medium', 'large'] as const
export const WALLPAPERS = ['none', 'dots', 'waves', 'glow'] as const

/** Everything that "Reset the appearance" puts back. */
const defaultAppearance = {
  /** "default" is the theme that the administrator has chosen. */
  theme: 'default' as 'default' | BrandTheme,
  /** Empty: what fits best. "theme": the one of the theme, also when the organisation has its own. */
  accent: '',
  fontSize: 15,
  density: 'comfortable' as (typeof DENSITIES)[number],
  bubbles: 'round' as (typeof BUBBLES)[number],
  avatars: 'medium' as (typeof AVATARS)[number],
  wallpaper: 'none' as (typeof WALLPAPERS)[number],
  /** Messages of one person in a row are shown as one block. */
  grouping: true,
  reducedMotion: false,
}
const defaults = {
  ...defaultAppearance,
  /** Width of the list of conversations on large screens, 0 for the automatic one. */
  sidebar: 0,
  /** Only symbols on the left, also where there is space for words. */
  smallNavigation: false,
  language: 'auto',
  hourCycle: 'auto' as 'auto' | 'h23' | 'h12',
  outputDeviceId: '',
  devices: { videoQuality: 'medium' } as DevicePreferences,
  /** Whether the microphone and the camera are on when a call begins. */
  startMuted: false,
  startWithCamera: false,
  sounds: defaultSounds as SoundSettings,
}
export type Settings = typeof defaults
export const SIDEBAR = { min: 260, max: 520 }

export function readSettings(raw: string | null): Settings {
  const result = structuredClone(defaults)
  let stored: Record<string, unknown> = {}
  try {
    stored = (JSON.parse(raw ?? '{}') ?? {}) as Record<string, unknown>
    for (const name of Object.keys(defaults) as (keyof Settings)[]) {
      if (typeof stored[name] === typeof defaults[name]) Object.assign(result, { [name]: stored[name] })
    }
  } catch {
    // Unreadable settings are replaced by the defaults.
  }
  const oneOf = <T extends string>(names: readonly T[], value: string, fallback: T): T =>
    names.find((name) => name === value) ?? fallback
  result.theme = oneOf(BRAND_THEMES, result.theme, 'default' as BrandTheme)
  if (result.accent !== 'theme' && !HEX.test(result.accent)) result.accent = ''
  // Until alpha 2 there was a switch for the compact mode.
  const density = stored.density === undefined && stored.compact === true ? 'compact' : result.density
  result.density = oneOf(DENSITIES, density, 'comfortable')
  result.bubbles = oneOf(BUBBLES, result.bubbles, 'round')
  result.avatars = oneOf(AVATARS, result.avatars, 'medium')
  result.wallpaper = oneOf(WALLPAPERS, result.wallpaper, 'none')
  result.hourCycle = oneOf(['auto', 'h23', 'h12'] as const, result.hourCycle, 'auto')
  result.sounds = readSounds(stored.sounds)
  result.devices = { ...defaults.devices, ...(result.devices ?? {}) }
  result.fontSize = Math.min(22, Math.max(12, result.fontSize))
  if (result.sidebar) result.sidebar = Math.min(SIDEBAR.max, Math.max(SIDEBAR.min, result.sidebar))
  return result
}

export const useSettings = defineStore('settings', () => {
  const values = reactive(readSettings(localStorage.getItem(KEY)))
  const brandColor = ref(defaultBranding.primaryColor)
  const brandTheme = ref<BrandTheme>('system')
  const brandAccents = ref<string[]>([])
  /** The colour of Nextcloud, for the theme that follows it. */
  const nextcloudColor = ref('')
  /** The administrator can decide that everybody sees the theme of the organisation. */
  const enforced = ref(false)
  const media = matchMedia('(prefers-color-scheme: dark)')
  const systemDark = ref(media.matches)
  media.addEventListener('change', (event) => (systemDark.value = event.matches))

  /** 1. what the administrator enforces, 2. the person, 3. the organisation, 4. Nemux Talk. */
  const preset = computed<BrandTheme>(() =>
    enforced.value || values.theme === 'default' ? brandTheme.value : values.theme,
  )
  const resolvedTheme = computed(() => paletteOf(preset.value, systemDark.value))
  const dark = computed(() => palette(resolvedTheme.value).scheme === 'dark')

  /** The accent for a preset, "" for the one of the palette. */
  function accentFor(name: string, choice = enforced.value ? '' : values.accent): string {
    if (choice === 'theme') return name === 'nextcloud' ? nextcloudColor.value : ''
    if (choice) return choice
    if (brandColor.value.toLowerCase() !== defaultBranding.primaryColor) return brandColor.value
    return name === 'nextcloud' ? nextcloudColor.value : ''
  }
  /** All colours as they would be with another preset, for the previews. */
  const look = (name: string, choice?: string) =>
    tokens(paletteOf(name, systemDark.value), accentFor(name, choice))
  /** Pictures of people in the size that was chosen. */
  const avatar = (size: number) => Math.round(size * { small: 0.8, medium: 1, large: 1.18 }[values.avatars])
  const colors = computed(() => look(preset.value))
  const accent = computed(() => accentFor(preset.value) || palette(resolvedTheme.value).accent)

  watch(values, () => localStorage.setItem(KEY, JSON.stringify(values)))
  watchEffect(() => {
    languagePreference.value = values.language
    hourCycle.value = values.hourCycle
  })
  watchEffect(() => {
    const root = document.documentElement
    root.dataset.theme = resolvedTheme.value
    root.dataset.scheme = dark.value ? 'dark' : 'light'
    root.style.colorScheme = dark.value ? 'dark' : 'light'
    for (const [name, color] of Object.entries(colors.value)) root.style.setProperty(name, color)
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', colors.value['--sidebar']!)
  })
  watchEffect(() => {
    const root = document.documentElement
    root.dataset.density = values.density
    root.dataset.bubbles = values.bubbles
    root.dataset.wallpaper = enforced.value ? 'none' : values.wallpaper
    root.dataset.motion = values.reducedMotion ? 'reduced' : 'full'
    root.lang = locale.value
    root.dir = direction.value
    root.style.setProperty('--font-size', `${values.fontSize}px`)
  })
  watch(locale, (value) => void savePreferences({ locale: value }).catch(() => undefined), {
    immediate: true,
  })

  function resetAppearance(): void {
    Object.assign(values, structuredClone(defaultAppearance))
  }
  function reset(): void {
    Object.assign(values, structuredClone(defaults))
    localStorage.removeItem(KEY)
  }
  return {
    values, brandColor, brandTheme, brandAccents, nextcloudColor, enforced, dark, preset, resolvedTheme, colors,
    accent, look, avatar, resetAppearance, reset,
  } // prettier-ignore
})
