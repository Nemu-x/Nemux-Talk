import { parseMessages, parseRooms } from '@nemux/talk-api'
import { expect, it } from 'vitest'
import { plainText, renderMarkdown } from '../../apps/web/src/lib/markdown'

/** Generous limits: these find accidental quadratic work, not small differences. */
function measure(limitMs: number, action: () => void): void {
  action()
  const start = performance.now()
  action()
  const duration = performance.now() - start
  console.log(`${expect.getState().currentTestName}: ${duration.toFixed(1)} ms`)
  expect(duration).toBeLessThan(limitMs)
}

const message = (id: number) => ({
  id,
  token: 'abcd1234',
  actorType: 'users',
  actorId: `user${id % 500}`,
  actorDisplayName: `User ${id % 500}`,
  timestamp: 1_700_000_000 + id,
  message: `Message **${id}** for {mention} with https://example.com/${id}`,
  messageParameters: { mention: { type: 'user', id: 'alice', name: 'Alice' } },
  systemMessage: '',
  messageType: 'comment',
  reactions: { '👍': id % 7 },
})

it('reads 5000 conversations', () => {
  const raw = Array.from({ length: 5000 }, (_, id) => ({
    id,
    token: `room${id}`,
    type: 2,
    name: `Room ${id}`,
    displayName: `Room ${id}`,
    lastActivity: id,
    lastMessage: message(id),
  }))
  measure(1500, () => expect(parseRooms(raw)).toHaveLength(5000))
})

it('reads 20000 messages', () => {
  const raw = Array.from({ length: 20_000 }, (_, id) => message(id + 1))
  measure(2500, () => expect(parseMessages(raw)).toHaveLength(20_000))
})

it('renders 2000 messages', () => {
  const messages = parseMessages(Array.from({ length: 2000 }, (_, id) => message(id + 1)))
  measure(3000, () => {
    for (const item of messages) {
      renderMarkdown(item.message, item.messageParameters, (_, object) => object.name)
      plainText(item)
    }
  })
})
