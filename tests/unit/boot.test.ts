import { readFileSync } from 'node:fs'
import { beforeEach, expect, it, vi } from 'vitest'
import themes from '../../apps/nextcloud-app/themes.json'

/** The script that stands in the page. Everything that it writes has to come from the file of themes. */
const boot = readFileSync('apps/nextcloud-app/js/boot.js', 'utf8')
const run = (stored: string | null, page: object = {}) => {
  const { palettes, adaptive } = themes
  const content = JSON.stringify({ palettes, adaptive, theme: 'nord', choice: true, ...page })
  const meta = (name: string) => Object.assign(document.createElement('meta'), { name, content })
  document.head.replaceChildren(meta('nemux-themes'), meta('theme-color'))
  if (stored !== null) localStorage.setItem('nemux-talk:settings', stored)
  new Function(boot)()
  return document.documentElement.style.getPropertyValue('--bg')
}

beforeEach(() => {
  localStorage.clear()
  document.documentElement.removeAttribute('style')
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
})

it('uses the theme of the person, unless the organisation decides', () => {
  const stored = JSON.stringify({ theme: 'forest' })
  expect(run(null)).toBe(themes.palettes.nord.bg)
  expect(run(stored)).toBe(themes.palettes.forest.bg)
  expect(run(stored, { choice: false })).toBe(themes.palettes.nord.bg)
})

it('takes names only, and never a colour or code from the browser', () => {
  for (const stored of [
    '{',
    'null',
    '[]',
    '{"theme":{"bg":"red"}}',
    '{"theme":"__proto__"}',
    '{"theme":"constructor"}',
    '{"theme":"nord;background:url(https://evil.example)","bg":"red","accent":"url(x)"}',
    '{"theme":"</script><script>alert(1)</script>"}',
  ]) {
    expect(run(stored), stored).toBe(themes.palettes.nord.bg)
    expect(document.documentElement.getAttribute('style'), stored).not.toMatch(/url|red|alert/)
  }
  expect(run(null, { theme: 'toString' }), 'the same as no theme').toBe(themes.palettes.light.bg)
})
