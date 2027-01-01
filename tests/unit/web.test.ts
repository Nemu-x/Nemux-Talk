import type { RichObject } from '@nemux/shared'
import { mount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import { describe, expect, it } from 'vitest'
import { formatDuration, translate } from '../../apps/web/src/i18n'
import { plainText, previewText, renderMarkdown, safeUrl } from '../../apps/web/src/lib/markdown'
import { detectBase } from '../../apps/web/src/lib/services'
import { browserName, sanitize, systemName } from '../../apps/web/src/lib/diagnostics'
import { contrast, readableOn, readableText, readSettings } from '../../apps/web/src/stores/settings'

const html = (source: string, objects: Record<string, RichObject> = {}) =>
  mount(
    defineComponent(
      () => () =>
        h(
          'div',
          renderMarkdown(source, objects, (_, object) => h('mark', object.name)),
        ),
    ),
  ).html({ raw: true })

describe('messages', () => {
  it('turns markup of other people into text', () => {
    const result = html('<img src=x onerror=alert(1)> <script>alert(1)</script>')
    expect(result).not.toContain('<img')
    expect(result).not.toContain('<script')
    expect(result).toContain('&lt;script&gt;')
  })

  it('opens only harmless links', () => {
    expect(html('[x](javascript:alert(1))')).not.toContain('<a')
    expect(html('[x](https://example.com)')).toContain('rel="noopener noreferrer nofollow"')
    expect(safeUrl('data:text/html,x')).toBeNull()
  })

  it('renders markdown and rich objects', () => {
    const alice = { type: 'user', id: 'alice', name: '<b>Alice</b>' }
    const result = html('**Hi** {mention} {other}', { mention: alice })
    expect(result).toContain('<strong>Hi</strong>')
    expect(result).toContain('<mark>&lt;b&gt;Alice&lt;/b&gt;</mark>')
    expect(result).toContain('{other}')
    expect(plainText({ message: 'Hi\n{mention}', messageParameters: { mention: alice } })).toBe(
      'Hi <b>Alice</b>',
    )
  })

  it('leaves formatting out of previews', () => {
    const message = '## News\n- **one** `two`\n- [three](https://example.com) {file}'
    const messageParameters = { file: { type: 'file', id: '1', name: 'a_b_c.txt' } }
    expect(previewText({ message, messageParameters, markdown: true })).toBe('News one two three a_b_c.txt')
    expect(previewText({ message: '## News', messageParameters: {} })).toBe('## News')
  })
})

describe('translations', () => {
  it('uses the plural forms of the language', () => {
    const count = (value: number) => translate('ru', 'chats.unread', { count: value })
    expect(new Set([count(1), count(3), count(5)]).size).toBe(3)
    expect(translate('en-GB', 'chats.unread', { count: 1 })).toBe('1 unread message')
  })

  it('falls back to English and then to the key', () => {
    expect(translate('xx', 'nav.chats')).toBe('Chats')
    expect(translate('en', 'no.such.key')).toBe('no.such.key')
  })
})

it('reads stored settings with suspicion', () => {
  const settings = readSettings('{"theme":"evil","accent":"url(x)","fontSize":900,"compact":true,"foo":1}')
  expect(settings).toMatchObject({ theme: 'default', accent: '', fontSize: 22, compact: true })
  expect(settings).not.toHaveProperty('foo')
  expect(readSettings('{broken').theme).toBe('default')
  const { sounds } = readSettings('{"sounds":{"volume":9,"ringtone":"https://x","off":["left","evil"]}}')
  expect(sounds).toEqual({ volume: 1, ringtone: 'classic', vibrate: true, off: ['left'] })
})

it('keeps every accent colour readable', () => {
  for (const color of [
    '#2f6bff',
    '#ffffff',
    '#000000',
    '#ffe600',
    '#ff0000',
    '#00ff00',
    '#808080',
    '#767676',
  ]) {
    expect(contrast(color, readableOn(color)), color).toBeGreaterThan(4.2)
    for (const background of ['#f4f6fb', '#1a2233', '#0e1119'])
      expect(contrast(readableText(color, background), background), color).toBeGreaterThanOrEqual(4.5)
  }
  expect(readableText('#102a6b', '#f4f6fb'), 'a colour that fits stays').toBe('#102a6b')
})

it('picks readable text on the accent colour', () => {
  expect(readableOn('#ffffff')).toBe('#000000')
  expect(readableOn('#102a6b')).toBe('#ffffff')
})

describe('diagnostics', () => {
  it('name the browser without what could identify a person', () => {
    const firefox = 'Mozilla/5.0 (Android 15; Mobile; rv:140.0) Gecko/140.0 Firefox/140.0'
    expect([browserName(firefox), systemName(firefox)]).toEqual(['Firefox 140', 'Android'])
    const safari =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) Version/18.4 Mobile/15E148 Safari/604.1'
    expect([browserName(safari), systemName(safari)]).toEqual(['Safari 18', 'iOS'])
    expect(browserName('curl')).toBe('unknown')
  })

  it('leave out addresses and secrets', () => {
    const message =
      'No route to wss://talk.example.com/x?ticket=1 (192.0.2.7), token 0123456789abcdef0123456789abcdef'
    expect(sanitize(message)).toBe('No route to [address] ([address]), token […]')
    expect(sanitize('x y '.repeat(200))).toHaveLength(200)
  })
})

it('finds its base path', () => {
  expect(detectBase('/cloud/index.php/apps/nemux_talk/app/chat/abcd')).toBe(
    '/cloud/index.php/apps/nemux_talk/',
  )
  expect(detectBase('/talk/')).toBe('/talk/')
})

it('formats durations', () => {
  expect([formatDuration(5), formatDuration(65), formatDuration(3700)]).toEqual(['00:05', '01:05', '1:01:40'])
})
