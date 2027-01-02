import type { ChatMessage } from '@nemux/shared'

/** The messages that Talk writes at the end of a call. */
const OVER = new Set(['call_ended', 'call_ended_everyone', 'call_missed', 'call_tried'])
export const isOver = (message: ChatMessage): boolean => OVER.has(message.systemMessage)
export const isMissed = (message: ChatMessage): boolean => message.systemMessage === 'call_missed'

/** The token out of a link to a conversation of this server, also of the official Talk. */
export function tokenOf(link: string, origin = location.origin): string | null {
  const text = link.trim()
  if (/^[a-z0-9]{4,30}$/.test(text)) return text
  try {
    const url = new URL(text)
    if (url.origin !== origin) return null
    return /\/(?:call|app\/chat)\/([a-z0-9]{4,30})\/?$/.exec(url.pathname)?.[1] ?? null
  } catch {
    return null
  }
}
