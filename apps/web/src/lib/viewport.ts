/**
 * Chromium and Firefox make the page smaller when the keyboard opens, as the viewport of the
 * document asks for. Safari lays the keyboard over the page and moves it up, and then the top
 * of the conversation or the field for the message is out of sight.
 */
export function followKeyboard(): void {
  const view = window.visualViewport
  if (!view) return
  const root = document.documentElement
  const update = () => {
    // Somebody who zooms in also gets a small viewport, and wants to move around in the page.
    const covered = view.scale < 1.01 && innerHeight - view.height > 120
    if (covered) {
      root.style.setProperty('--app-height', `${view.height}px`)
      scrollTo(0, 0)
    } else {
      root.style.removeProperty('--app-height')
    }
  }
  view.addEventListener('resize', update)
  view.addEventListener('scroll', update)
}
