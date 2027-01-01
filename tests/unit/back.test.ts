import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'
import { closeWithBack } from '../../apps/web/src/lib/back'

const router = vi.hoisted(() => ({ hooks: new Set<(to: object, from: object) => void>() }))
vi.mock('../../apps/web/src/router', () => ({
  router: {
    afterEach: (hook: (to: object, from: object) => void) => {
      router.hooks.add(hook)
      return () => router.hooks.delete(hook)
    },
  },
}))

let phone: boolean
const settle = () => new Promise((resolve) => setTimeout(resolve, 60))
const back = async () => {
  history.back()
  await settle()
}
const layers = (...names: string[]) => {
  const open = Object.fromEntries(names.map((name) => [name, ref(false)]))
  const wrapper = mount({
    setup() {
      for (const state of Object.values(open))
        closeWithBack(
          () => state.value,
          () => (state.value = false),
        )
      return () => null
    },
  })
  const set = async (name: string, value: boolean) => {
    open[name]!.value = value
    await nextTick()
  }
  const now = () => names.filter((name) => open[name]!.value)
  return { wrapper, set, now }
}

beforeEach(() => {
  phone = true
  vi.stubGlobal('matchMedia', () => ({ matches: phone }))
  history.pushState({ page: 'list' }, '')
  history.pushState({ page: 'chat' }, '')
})
afterEach(() => vi.unstubAllGlobals())
const page = () => (history.state as { page?: string }).page

it('closes what lies on top, one after the other, and then leaves the page', async () => {
  const { set, now, wrapper } = layers('info', 'menu')
  await set('info', true)
  await set('menu', true)
  await back()
  expect(now()).toEqual(['info'])
  await back()
  expect([now(), page()]).toEqual([[], 'chat'])
  await back()
  expect(page()).toBe('list')
  wrapper.unmount()
})

it('leaves no step behind when something is closed in another way', async () => {
  const { set, wrapper } = layers('info')
  await set('info', true)
  await set('info', false)
  await settle()
  expect(history.state).not.toHaveProperty('layer')
  await back()
  expect(page()).toBe('list')
  wrapper.unmount()
})

it('skips what was closed by going to another page', async () => {
  const { set, wrapper } = layers('info')
  await set('info', true)
  // As the router does it: the next page lies on top before the panel is gone.
  history.pushState({ page: 'next' }, '')
  await set('info', false)
  await settle()
  expect(page()).toBe('next')
  await back()
  expect([page(), history.state]).toEqual(['chat', expect.not.objectContaining({ layer: expect.anything() })])
  wrapper.unmount()
})

it('closes a call although the router hears about the step back as well', async () => {
  const open = ref(true)
  const navigated = (to: string, from: string) =>
    router.hooks.forEach((hook) => hook({ fullPath: to }, { fullPath: from }))
  // Chromium runs the handler of the router first.
  const first = () => navigated('/next', '/next')
  addEventListener('popstate', first, { capture: true })
  const wrapper = mount({
    setup() {
      closeWithBack(
        () => open.value,
        () => (open.value = false),
        true,
      )
      return () => null
    },
  })
  // The call stays on top when another page opens below it.
  history.pushState({ page: 'next' }, '')
  navigated('/next', '/chat')
  expect(history.state).toMatchObject({ page: 'next', layer: expect.any(Number) })
  await back()
  expect([open.value, page()]).toEqual([false, 'next'])
  expect(history.state).not.toHaveProperty('layer')
  removeEventListener('popstate', first, { capture: true })
  wrapper.unmount()
})

it('does nothing on a large screen', async () => {
  phone = false
  const { set, now, wrapper } = layers('info')
  const before = history.length
  await set('info', true)
  expect(history.length).toBe(before)
  expect(now()).toEqual(['info'])
  wrapper.unmount()
})
