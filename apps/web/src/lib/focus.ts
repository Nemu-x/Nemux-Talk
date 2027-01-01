import type { Directive } from 'vue'

const FOCUSABLE =
  'button:not(:disabled), a[href], input:not(:disabled):not([hidden]), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]'
const before = new WeakMap<HTMLElement, { from: Element | null; keep: (event: KeyboardEvent) => void }>()

/** For dialogs: the focus moves in, stays in, and returns to where it came from. */
export const vFocusInside: Directive<HTMLElement> = {
  mounted(element) {
    const from = document.activeElement
    const keep = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return
      const items = [...element.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((item) => item.offsetParent)
      if (!items.length) return
      const index = items.indexOf(document.activeElement as HTMLElement)
      const [first, last] = [items[0]!, items.at(-1)!]
      if (event.shiftKey && index <= 0) last.focus()
      else if (!event.shiftKey && (index < 0 || index === items.length - 1)) first.focus()
      else return
      event.preventDefault()
    }
    element.addEventListener('keydown', keep)
    before.set(element, { from, keep })
    if (!element.contains(from)) {
      element.tabIndex = -1
      element.focus({ preventScroll: true })
    }
  },
  unmounted(element) {
    const state = before.get(element)
    if (!state) return
    element.removeEventListener('keydown', state.keep)
    if (
      state.from instanceof HTMLElement &&
      state.from.isConnected &&
      document.activeElement === document.body
    )
      state.from.focus({ preventScroll: true })
  },
}
