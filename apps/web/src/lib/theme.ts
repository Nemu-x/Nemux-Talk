import themes from '../../../nextcloud-app/themes.json'

/**
 * Themes are data: one file with the colours of every palette, which the page, the server
 * and the administration share. Everything that depends on the accent colour is worked out
 * here, so that any accent stays readable on any palette.
 */
export type Palette = (typeof themes.palettes)['light']
export type PaletteId = keyof typeof themes.palettes
export type Scheme = 'light' | 'dark'
export const PRESETS = themes.presets as string[]
const palettes = themes.palettes as Record<PaletteId, Palette>
const adaptive = themes.adaptive as Record<string, Record<Scheme, PaletteId>>

/** The palette behind a preset. Two presets follow the light or dark mode of the system. */
export function paletteOf(preset: string, systemDark: boolean): PaletteId {
  const name = adaptive[preset]?.[systemDark ? 'dark' : 'light'] ?? preset
  return name in palettes ? (name as PaletteId) : systemDark ? 'dark' : 'light'
}
export const palette = (id: PaletteId): Palette => palettes[id]

// --- colours

export const HEX = /^#[0-9a-f]{6}$/i
export type Rgb = [red: number, green: number, blue: number]
export const toRgb = (color: string): Rgb => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)) as Rgb
export const toHex = (rgb: number[]): string =>
  `#${rgb
    .map((value) =>
      Math.round(Math.min(255, Math.max(0, value)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`

/** Hue 0 to 360, saturation and value 0 to 1. */
export type Hsv = [hue: number, saturation: number, value: number]
export function toHsv(color: string): Hsv {
  const [r, g, b] = toRgb(color).map((value) => value / 255) as Rgb
  const max = Math.max(r, g, b)
  const range = max - Math.min(r, g, b)
  let hue = 0
  if (range) {
    if (max === r) hue = ((g - b) / range + 6) % 6
    else if (max === g) hue = (b - r) / range + 2
    else hue = (r - g) / range + 4
  }
  return [hue * 60, max ? range / max : 0, max]
}
export function fromHsv([hue, saturation, value]: Hsv): string {
  const part = (n: number) => {
    const k = (n + hue / 60) % 6
    return 255 * (value - value * saturation * Math.max(0, Math.min(k, 4 - k, 1)))
  }
  return toHex([part(5), part(3), part(1)])
}

/** Relative luminance of WCAG, 0 for black and 1 for white. */
function luminance(color: string): number {
  const [r, g, b] = toRgb(color).map((channel) => {
    const value = channel / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }) as Rgb
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export function contrast(one: string, two: string): number {
  const [light, dark] = [luminance(one), luminance(two)].sort((a, b) => b - a) as [number, number]
  return (light + 0.05) / (dark + 0.05)
}
/** "share" of the first colour, the rest of the second one. */
export function mix(one: string, two: string, share: number): string {
  const [first, second] = [toRgb(one), toRgb(two)]
  return toHex(first.map((value, index) => value * share + second[index]! * (1 - share)))
}

/** WCAG AA for ordinary text. */
const TEXT = 4.5

/** The same colour, but dark or light enough for text on all of these backgrounds. */
export function readableText(color: string, ...backgrounds: string[]): string {
  const target = luminance(backgrounds[0]!) > 0.3 ? '#000000' : '#ffffff'
  for (let share = 0; share < 1; share += 0.05) {
    const result = mix(target, color, share)
    if (backgrounds.every((background) => contrast(result, background) >= TEXT)) return result
  }
  return target
}

/** A surface in the accent colour with the text on it. A middle blue gets a little darker for white. */
export function fillOf(color: string): { fill: string; on: string } {
  if (contrast('#ffffff', color) < 3) return { fill: color, on: '#000000' }
  return { fill: readableText(color, '#ffffff'), on: '#ffffff' }
}

/** As much of the accent as wanted, but never so much that the text on it gets hard to read. */
function tint(text: string, accent: string, base: string, share: number): string {
  while (share > 0 && contrast(text, mix(accent, base, share)) < 6.5) share -= 0.02
  return mix(accent, base, Math.max(0, share))
}

/** Every colour of the interface as CSS variables, see docs/themes.md. */
export function tokens(id: PaletteId, accentColor = ''): Record<string, string> {
  const base = palettes[id]
  const own = HEX.test(accentColor)
  const accent = own ? accentColor : base.accent
  const dark = base.scheme === 'dark'
  const { fill, on } = fillOf(accent)
  const bubble = tint(base.text, accent, base.bubble, dark ? 0.3 : 0.16)
  const navActive = mix(accent, base.nav, 0.15)
  const selected = tint(base.text, accent, base.sidebar, dark ? 0.26 : 0.14)
  return {
    '--bg': base.bg,
    '--nav': base.nav,
    '--nav-text': base.navText,
    '--nav-active': navActive,
    '--nav-current': readableText(accent, base.nav, navActive),
    '--sidebar': base.sidebar,
    '--surface': base.surface,
    '--surface-2': base.raised,
    '--hover': base.hover,
    '--line': base.line,
    '--text': base.text,
    '--soft': base.soft,
    '--muted': base.muted,
    '--accent': fill,
    '--on-accent': on,
    '--accent-2': readableText(own ? accent : base.accent2, base.surface, base.sidebar, base.raised),
    '--link': readableText(accent, base.hover, base.raised, base.surface, base.sidebar, base.bg, base.bubble),
    '--bubble': base.bubble,
    '--own': bubble,
    '--own-text': readableText(base.text, bubble),
    '--own-muted': readableText(base.muted, bubble),
    '--own-link': readableText(accent, bubble),
    '--selected': selected,
    '--selected-text': readableText(base.text, selected),
    '--selected-muted': readableText(base.muted, selected),
    '--ok': base.ok,
    '--warn': base.warn,
    '--danger': base.danger,
    '--call': base.call,
    '--call-raised': base.callRaised,
  }
}
