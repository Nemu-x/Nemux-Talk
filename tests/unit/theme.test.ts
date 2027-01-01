import { BRAND_THEMES, parseConfig } from '@nemux/auth'
import { describe, expect, it } from 'vitest'
import themes from '../../apps/nextcloud-app/themes.json'
import {
  contrast,
  fillOf,
  fromHsv,
  palette,
  type PaletteId,
  paletteOf,
  PRESETS,
  readableText,
  toHsv,
  tokens,
} from '../../apps/web/src/lib/theme'

const ACCENTS = ['', '#2f6bff', '#ffffff', '#000000', '#ffe600', '#ff0000', '#00ff00', '#808080', '#767676']

describe('themes', () => {
  it('are the same for the page and the server', () => {
    expect(PRESETS).toEqual([...BRAND_THEMES])
    for (const name of PRESETS)
      for (const dark of [true, false]) expect(themes.palettes).toHaveProperty(paletteOf(name, dark))
    expect([paletteOf('system', true), paletteOf('system', false)]).toEqual(['dark', 'light'])
    expect(paletteOf('something new', true), 'unknown names are harmless').toBe('dark')
  })

  it.each(Object.keys(themes.palettes) as PaletteId[])('%s is complete and readable', (id) => {
    const colors = palette(id)
    for (const [name, color] of Object.entries(colors))
      if (name !== 'scheme') expect(color, name).toMatch(/^#[0-9a-f]{6}$/)
    expect(Object.keys(colors)).toEqual(Object.keys(palette('light')))
    for (const accent of ACCENTS) {
      const look = tokens(id, accent)
      const pairs: [string, string[]][] = [
        ['--text', ['--bg', '--sidebar', '--surface', '--surface-2', '--hover', '--bubble']],
        ['--muted', ['--bg', '--sidebar', '--surface', '--surface-2', '--bubble']],
        ['--link', ['--bg', '--sidebar', '--surface', '--surface-2', '--hover', '--bubble']],
        ['--nav-text', ['--nav']],
        ['--nav-current', ['--nav', '--nav-active']],
        ['--own-text', ['--own']],
        ['--own-muted', ['--own']],
        ['--own-link', ['--own']],
        ['--selected-text', ['--selected']],
        ['--selected-muted', ['--selected']],
        ['--on-accent', ['--accent']],
        ['--danger', ['--surface']],
        ['--ok', ['--sidebar', '--surface']],
      ]
      for (const [text, backgrounds] of pairs)
        for (const background of backgrounds)
          expect(
            contrast(look[text]!, look[background]!),
            `${text} on ${background} with ${accent || 'its own accent'}`,
          ).toBeGreaterThanOrEqual(4.5)
      expect(contrast('#f1f4fb', look['--call-raised']!), 'the call').toBeGreaterThanOrEqual(7)
    }
  })

  it('never let a strange accent into the page', () => {
    for (const accent of ['red', 'url(x)', '#12345', '#2f6bff;}'])
      expect(tokens('light', accent)).toEqual(tokens('light'))
  })
})

describe('colours', () => {
  it('survive the picker', () => {
    for (const color of ACCENTS.filter(Boolean)) expect(fromHsv(toHsv(color))).toBe(color)
    expect(toHsv('#ff0000')).toEqual([0, 1, 1])
  })

  it('stay as they are where they can be read', () => {
    expect(readableText('#102a6b', '#f4f6fb')).toBe('#102a6b')
    expect(fillOf('#102a6b')).toEqual({ fill: '#102a6b', on: '#ffffff' })
    expect(fillOf('#ffe600')).toEqual({ fill: '#ffe600', on: '#000000' })
  })
})

it('offers only real colours of the organisation', () => {
  const { branding, nextcloudColor } = parseConfig(
    {
      nextcloudColor: 'javascript:1',
      branding: { accents: '#aa3300,red,#00AA11,url(x)', theme: 'nord' },
    },
    '/talk/',
  )
  expect(branding).toMatchObject({ accents: ['#aa3300', '#00AA11'], theme: 'nord' })
  expect(nextcloudColor).toBe('')
  expect(
    parseConfig({ branding: { accents: Array(20).fill('#123456').join() } }, '/').branding.accents,
  ).toHaveLength(8)
})
