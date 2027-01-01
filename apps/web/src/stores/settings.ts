import { BRAND_THEMES, type BrandTheme } from '@nemux/auth'
import type { DevicePreferences } from '@nemux/call-engine'
import { savePreferences } from '@nemux/notifications'
import { defineStore } from 'pinia'
import { computed, reactive, ref, watch, watchEffect } from 'vue'
import { direction, hourCycle, languagePreference, locale } from '../i18n'
import { defaultSounds, RINGTONES, SOUNDS, type SoundSettings } from '../lib/sounds'

/** Appearance and device choices. Nothing in here identifies a person or grants access. */
const KEY = 'nemux-talk:settings'

const defaults = {
  /** "default" is the theme that the administrator has chosen. */
  theme: 'default' as 'default' | BrandTheme,
  accent: '',
  fontSize: 15,
  compact: false,
  reducedMotion: false,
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

export function readSettings(raw: string | null): Settings {
  const result = structuredClone(defaults)
  try {
    const stored = JSON.parse(raw ?? '{}') as Record<string, unknown>
    for (const name of Object.keys(defaults) as (keyof Settings)[]) {
      if (typeof stored[name] === typeof defaults[name]) Object.assign(result, { [name]: stored[name] })
    }
  } catch {
    // Unreadable settings are replaced by the defaults.
  }
  if (!(BRAND_THEMES as readonly string[]).includes(result.theme)) result.theme = 'default'
  if (!/^(#[0-9a-f]{6})?$/i.test(result.accent)) result.accent = ''
  const sounds: Partial<SoundSettings> = result.sounds ?? {}
  const volume = Number(sounds.volume ?? defaultSounds.volume)
  result.sounds = {
    volume: Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : defaultSounds.volume,
    ringtone: RINGTONES.find((name) => name === sounds.ringtone) ?? defaultSounds.ringtone,
    vibrate: sounds.vibrate !== false,
    off: SOUNDS.filter((name) => Array.isArray(sounds.off) && sounds.off.includes(name)),
  }
  result.fontSize = Math.min(22, Math.max(12, result.fontSize))
  return result
}

const channels = (color: string) => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16))

/** Relative luminance of WCAG, 0 for black and 1 for white. */
function luminance(color: string): number {
  const [r, g, b] = channels(color).map((channel) => {
    const value = channel / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export function contrast(one: string, two: string): number {
  const [light, dark] = [luminance(one), luminance(two)].sort((a, b) => b - a) as [number, number]
  return (light + 0.05) / (dark + 0.05)
}

/** Text on the given colour. White is preferred as long as it reaches 4.2:1. */
export const readableOn = (color: string): string =>
  contrast('#ffffff', color) >= 4.2 ? '#ffffff' : '#000000'

/** The same colour, but dark or light enough for text on this background. */
export function readableText(color: string, background: string): string {
  const target = luminance(background) > 0.5 ? 0 : 255
  for (let share = 0; share < 1; share += 0.1) {
    const mixed = channels(color).map((value) => Math.round(value + (target - value) * share))
    const result = `#${mixed.map((value) => value.toString(16).padStart(2, '0')).join('')}`
    if (contrast(result, background) >= 4.5) return result
  }
  return target ? '#ffffff' : '#000000'
}
/** --surface-2 and --surface in styles.css, where links are. */
const BACKGROUNDS = { light: '#f4f6fb', dark: '#1a2233', amoled: '#0e1119' }

export const useSettings = defineStore('settings', () => {
  const values = reactive(readSettings(localStorage.getItem(KEY)))
  const brandColor = ref('#2f6bff')
  const brandTheme = ref<BrandTheme>('system')
  /** The administrator can decide that everybody sees the theme of the organisation. */
  const enforced = ref(false)
  const media = matchMedia('(prefers-color-scheme: dark)')
  const systemDark = ref(media.matches)
  media.addEventListener('change', (event) => (systemDark.value = event.matches))

  const resolvedTheme = computed(() => {
    const theme = enforced.value || values.theme === 'default' ? brandTheme.value : values.theme
    return theme === 'system' ? (systemDark.value ? 'dark' : 'light') : theme
  })
  const dark = computed(() => resolvedTheme.value !== 'light')

  watch(values, () => localStorage.setItem(KEY, JSON.stringify(values)))
  watchEffect(() => {
    languagePreference.value = values.language
    hourCycle.value = values.hourCycle
  })
  watchEffect(() => {
    const root = document.documentElement
    const accent = (!enforced.value && values.accent) || brandColor.value
    root.dataset.theme = resolvedTheme.value
    root.dataset.density = values.compact ? 'compact' : 'normal'
    root.dataset.motion = values.reducedMotion ? 'reduced' : 'full'
    root.lang = locale.value
    root.dir = direction.value
    root.style.setProperty('--accent', accent)
    root.style.setProperty('--on-accent', readableOn(accent))
    root.style.setProperty('--link', readableText(accent, BACKGROUNDS[resolvedTheme.value]))
    root.style.setProperty('--font-size', `${values.fontSize}px`)
  })
  watch(locale, (value) => void savePreferences({ locale: value }).catch(() => undefined), {
    immediate: true,
  })

  function reset(): void {
    Object.assign(values, structuredClone(defaults))
    localStorage.removeItem(KEY)
  }
  return { values, brandColor, brandTheme, enforced, dark, resolvedTheme, reset }
})
