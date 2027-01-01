import { computed, ref } from 'vue'
import en from './en.json'
import ru from './ru.json'

export type Messages = Record<string, string>

/** To add a language, add a JSON file here; missing keys fall back to English. */
const catalogs: Record<string, Messages> = { en, ru }
const RTL = new Set(['ar', 'fa', 'he', 'ur'])

export const languages = Object.keys(catalogs)
export const languagePreference = ref('auto')
export const hourCycle = ref<'auto' | 'h23' | 'h12'>('auto')

export const locale = computed(() => {
  const wanted = languagePreference.value === 'auto' ? navigator.languages : [languagePreference.value]
  return wanted.find((tag) => catalogs[base(tag)]) ?? 'en'
})

export const direction = computed(() => (RTL.has(base(locale.value)) ? 'rtl' : 'ltr'))

function base(tag: string): string {
  return tag.toLowerCase().split('-')[0] ?? 'en'
}

type Params = Record<string, string | number>

export function translate(tag: string, key: string, params: Params = {}): string {
  const catalog = catalogs[base(tag)] ?? (en as Messages)
  const candidates =
    typeof params.count === 'number'
      ? [`${key}_${new Intl.PluralRules(tag).select(params.count)}`, `${key}_other`, key]
      : [key]
  const text =
    candidates.map((name) => catalog[name]).find(Boolean) ??
    candidates.map((name) => (en as Messages)[name]).find(Boolean) ??
    key
  return text.replace(/\{(\w+)\}/g, (match, name: string) => String(params[name] ?? match))
}

export const t = (key: string, params?: Params): string => translate(locale.value, key, params)

const clock = (): Intl.DateTimeFormatOptions =>
  hourCycle.value === 'auto' ? {} : { hourCycle: hourCycle.value }

export const formatTime = (seconds: number): string =>
  new Intl.DateTimeFormat(locale.value, { hour: '2-digit', minute: '2-digit', ...clock() }).format(
    seconds * 1000,
  )

export const formatDateTime = (ms: number): string =>
  new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short', ...clock() }).format(ms)

export const dayKey = (seconds: number): string => new Date(seconds * 1000).toDateString()

export function formatDay(seconds: number, now = new Date()): string {
  const date = new Date(seconds * 1000)
  const midnight = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime()
  const days = Math.round((midnight(now) - midnight(date)) / 86_400_000)
  if (days >= 0 && days < 2) {
    const text = new Intl.RelativeTimeFormat(locale.value, { numeric: 'auto' }).format(-days, 'day')
    return text.charAt(0).toLocaleUpperCase(locale.value) + text.slice(1)
  }
  return new Intl.DateTimeFormat(locale.value, {
    day: 'numeric',
    month: 'long',
    year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  }).format(date)
}

/** Time for today, a short date otherwise. */
export function formatListTime(seconds: number): string {
  if (!seconds) return ''
  return dayKey(seconds) === new Date().toDateString()
    ? formatTime(seconds)
    : new Intl.DateTimeFormat(locale.value, { day: 'numeric', month: 'short' }).format(seconds * 1000)
}

export function formatDuration(seconds: number): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  const total = Math.max(0, Math.floor(seconds))
  const hours = Math.floor(total / 3600)
  return `${hours ? `${hours}:` : ''}${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`
}
