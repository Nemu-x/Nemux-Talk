import type { DevicePreferences } from '@nemux/call-engine'
import { savePreferences } from '@nemux/notifications'
import { defineStore } from 'pinia'
import { computed, reactive, ref, watch, watchEffect } from 'vue'
import { direction, hourCycle, languagePreference, locale } from '../i18n'
import { defaultSounds, RINGTONES, SOUNDS, type SoundSettings } from '../lib/sounds'

/** Appearance and device choices. Nothing in here identifies a person or grants access. */
const KEY = 'nemux-talk:settings'

const defaults = {
  theme: 'system' as 'system' | 'light' | 'dark' | 'amoled',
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
  if (!['system', 'light', 'dark', 'amoled'].includes(result.theme)) result.theme = 'system'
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

/** Black or white, whichever is easier to read on the given colour (WCAG luminance). */
export function readableOn(color: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const value = parseInt(color.slice(i, i + 2), 16) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3 ? '#000000' : '#ffffff'
}

export const useSettings = defineStore('settings', () => {
  const values = reactive(readSettings(localStorage.getItem(KEY)))
  const brandColor = ref('#2f6bff')
  const media = matchMedia('(prefers-color-scheme: dark)')
  const systemDark = ref(media.matches)
  media.addEventListener('change', (event) => (systemDark.value = event.matches))

  const resolvedTheme = computed(() =>
    values.theme === 'system' ? (systemDark.value ? 'dark' : 'light') : values.theme,
  )
  const dark = computed(() => resolvedTheme.value !== 'light')

  watch(values, () => localStorage.setItem(KEY, JSON.stringify(values)))
  watchEffect(() => {
    languagePreference.value = values.language
    hourCycle.value = values.hourCycle
  })
  watchEffect(() => {
    const root = document.documentElement
    const accent = values.accent || brandColor.value
    root.dataset.theme = resolvedTheme.value
    root.dataset.density = values.compact ? 'compact' : 'normal'
    root.dataset.motion = values.reducedMotion ? 'reduced' : 'full'
    root.lang = locale.value
    root.dir = direction.value
    root.style.setProperty('--accent', accent)
    root.style.setProperty('--on-accent', readableOn(accent))
    root.style.setProperty('--font-size', `${values.fontSize}px`)
  })
  watch(locale, (value) => void savePreferences({ locale: value }).catch(() => undefined), {
    immediate: true,
  })

  function reset(): void {
    Object.assign(values, structuredClone(defaults))
    localStorage.removeItem(KEY)
  }
  return { values, brandColor, dark, resolvedTheme, reset }
})
