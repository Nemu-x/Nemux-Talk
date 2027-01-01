/**
 * SPDX-FileCopyrightText: 2026 Nemux Talk contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * Stands in the head of the page, so that it has the right colours before the app is loaded.
 * The app sets the same values again, and many more, in src/stores/settings.ts.
 */
;(() => {
  const { palettes, adaptive, theme, choice } = JSON.parse(
    document.querySelector('meta[name=nemux-themes]').content,
  )
  let chosen
  try {
    chosen = JSON.parse(localStorage.getItem('nemux-talk:settings')).theme
  } catch {
    // Nobody has chosen anything here.
  }
  const scheme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  const find = (name) => palettes[Object.hasOwn(adaptive, name) ? adaptive[name][scheme] : name]
  const known = (name) => typeof name === 'string' && (Object.hasOwn(adaptive, name) || Object.hasOwn(palettes, name))
  const palette = find(choice && known(chosen) ? chosen : known(theme) ? theme : 'system')
  const root = document.documentElement
  root.dataset.scheme = root.style.colorScheme = palette.scheme
  for (const name of ['bg', 'text', 'surface', 'muted', 'sidebar'])
    root.style.setProperty(`--${name}`, palette[name])
  document.querySelector('meta[name=theme-color]').content = palette.sidebar
})()
