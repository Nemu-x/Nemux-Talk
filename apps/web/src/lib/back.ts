import { onBeforeUnmount, watch } from 'vue'
import { router } from '../router'

/** Large screens have no back button that people press to close something. */
const PHONE = '(max-width: 767px)'

/** What is open, from the bottom to the top, by the number that its entry in the history has. */
const layers = new Map<number, () => void>()
// Starts with the time, because the entries of an earlier visit are still in the history.
let last = Date.now()
const current = () => (history.state as { layer?: number } | null)?.layer ?? 0

function add(close: () => void): number {
  const id = ++last
  layers.set(id, close)
  // With the same address, so the router has nothing to do for it.
  history.pushState({ ...history.state, layer: id }, '')
  return id
}

function goneBack() {
  const now = current()
  for (const [id, close] of [...layers].reverse()) {
    if (id <= now) break
    layers.delete(id)
    close()
  }
  // The entry of something that was closed in another way. Nobody wants to stop there.
  if (now && !layers.has(now)) history.back()
}
addEventListener('popstate', goneBack)

/**
 * On a phone "back" closes what lies on top, and only then leaves the page.
 * With "follow" it stays on top when another page is opened below it, as a call does.
 */
export function closeWithBack(isOpen: () => boolean, close: () => void, follow = false): void {
  let mine = 0
  const shut = () => {
    mine = 0
    close()
  }
  function closed(): void {
    if (!layers.delete(mine)) return
    const layer = mine
    mine = 0
    // Often the next page is opened in the same moment. Then its entry is on top already.
    setTimeout(() => {
      if (current() === layer) history.back()
    })
  }
  watch(
    isOpen,
    (open) => {
      if (!open) closed()
      else if (!mine && matchMedia(PHONE).matches) mine = add(shut)
    },
    { immediate: true },
  )
  const unfollow = router.afterEach((to, from) => {
    // The router reports a step back from a layer as well, often before it is closed here.
    if (!follow || !mine || to.fullPath === from.fullPath || current() === mine) return
    layers.delete(mine)
    mine = add(shut)
  })
  onBeforeUnmount(() => {
    unfollow()
    closed()
  })
}
