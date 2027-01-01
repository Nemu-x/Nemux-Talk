import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { useSettings } from '../../apps/web/src/stores/settings'

const KEY = 'nemux-talk:settings'
const color = (name: string) => document.documentElement.style.getPropertyValue(name)

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => undefined }))
  setActivePinia(createPinia())
})

describe('who decides about the appearance', () => {
  it('asks the organisation, until the person has chosen', async () => {
    const settings = useSettings()
    expect(settings.resolvedTheme, 'Nemux Talk').toBe('dark')
    settings.brandTheme = 'forest'
    settings.brandColor = '#aa3300'
    await nextTick()
    expect([settings.resolvedTheme, settings.accent]).toEqual(['forest', '#aa3300'])
    settings.values.theme = 'nord'
    settings.values.accent = '#00aa11'
    await nextTick()
    expect([settings.resolvedTheme, settings.accent]).toEqual(['nord', '#00aa11'])
    expect(document.documentElement.dataset.theme).toBe('nord')
    expect(JSON.parse(localStorage.getItem(KEY)!)).toMatchObject({ theme: 'nord' })
  })

  it('obeys the administrator, and keeps the choice for later', async () => {
    const settings = useSettings()
    settings.values.theme = 'nord'
    settings.values.accent = '#00aa11'
    settings.values.wallpaper = 'dots'
    settings.brandTheme = 'lavender'
    settings.enforced = true
    await nextTick()
    expect(settings.resolvedTheme).toBe('lavender')
    expect(settings.accent).toBe('#7a4fd0')
    expect(document.documentElement.dataset.wallpaper).toBe('none')
    settings.enforced = false
    await nextTick()
    expect([settings.resolvedTheme, settings.accent]).toEqual(['nord', '#00aa11'])
  })

  it('follows the colour of Nextcloud only in that theme', () => {
    const settings = useSettings()
    settings.nextcloudColor = '#0082c9'
    expect(settings.accent).not.toBe('#0082c9')
    settings.values.theme = 'nextcloud'
    expect(settings.accent).toBe('#0082c9')
    settings.brandColor = '#aa3300'
    expect(settings.accent, 'the organisation is more specific').toBe('#aa3300')
    settings.values.accent = 'theme'
    expect(settings.accent).toBe('#0082c9')
  })
})

it('resets the appearance and nothing else', async () => {
  const settings = useSettings()
  Object.assign(settings.values, { theme: 'nord', density: 'compact', language: 'ru', startMuted: true })
  settings.resetAppearance()
  expect(settings.values).toMatchObject({
    theme: 'default',
    density: 'comfortable',
    language: 'ru',
    startMuted: true,
  })
  settings.values.theme = 'graphite'
  await nextTick()
  expect(color('--accent')).not.toBe('')
  expect(color('--bg')).toBe('#17181a')
})
