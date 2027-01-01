import type { ChatMessage, Room } from '@nemux/shared'
import { ApiError, NetworkError, parseMessages, parseRooms } from '@nemux/talk-api'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { type Services, setServices } from '../../apps/web/src/lib/services'
import { mergeMessages, useChat } from '../../apps/web/src/stores/chat'
import { filterRooms, sortRooms, useRooms } from '../../apps/web/src/stores/rooms'

vi.mock('../../apps/web/src/stores/realtime', () => ({
  useRealtime: () => ({ enter: async () => undefined, exit: async () => undefined }),
}))

const message = (id: number, extra: object = {}): ChatMessage =>
  parseMessages([
    {
      id,
      token: 'abcd1234',
      actorType: 'users',
      actorId: 'bob',
      actorDisplayName: 'Bob',
      timestamp: id,
      message: `Message ${id}`,
      messageParameters: {},
      systemMessage: '',
      messageType: 'comment',
      reactions: {},
      ...extra,
    },
  ])[0]!
const room = (token: string, extra: object = {}): Room =>
  parseRooms([{ id: 1, token, type: 2, name: token, displayName: token, lastActivity: 1, ...extra }])[0]!

const page = (messages: ChatMessage[]) => ({ messages, lastGiven: null, lastCommonRead: null })
const never = () => new Promise<never>(() => undefined)
const api = {
  room: vi.fn(),
  rooms: vi.fn(),
  history: vi.fn(),
  poll: vi.fn(),
  send: vi.fn(),
  markRead: vi.fn(),
  setReaction: vi.fn(),
}

beforeEach(() => {
  setActivePinia(createPinia())
  for (const mock of Object.values(api)) mock.mockReset().mockResolvedValue(undefined)
  api.room.mockResolvedValue(room('abcd1234'))
  api.rooms.mockResolvedValue({ rooms: [], modifiedBefore: 1 })
  api.history.mockResolvedValue(page([message(1), message(2)]))
  api.poll.mockImplementation(never)
  setServices({ api, user: { id: 'alice' } } as unknown as Services)
})

describe('merging messages', () => {
  it('never shows one twice and keeps the order', () => {
    const merged = mergeMessages([message(1), message(3)], [message(3), message(2)])
    expect(merged.map((item) => item.id)).toEqual([1, 2, 3])
  })

  it('applies edits and deletions to the original', () => {
    const event = message(9, {
      systemMessage: 'message_edited',
      parent: { ...message(1), message: 'Changed' },
    })
    const merged = mergeMessages([message(1)], [event])
    expect(merged.map((item) => item.message)).toEqual(['Changed'])
  })
})

describe('sending', () => {
  const sent = () => api.send.mock.calls.map(([, text, options]) => [text, options.referenceId])

  it('replaces the waiting message, also when the poll is faster than the answer', async () => {
    const chat = useChat()
    await chat.open('abcd1234')
    api.send.mockImplementation(async (_token, _text, { referenceId }) => message(3, { referenceId }))
    await chat.send('Hello')
    expect(chat.outbox).toEqual([])
    expect(chat.messages.map((item) => item.id)).toEqual([1, 2, 3])
  })

  it('does not send again when the answer got lost', async () => {
    const chat = useChat()
    await chat.open('abcd1234')
    api.send.mockRejectedValue(new NetworkError(new Error('gone')))
    await chat.send('Hello')
    expect(chat.outbox).toMatchObject([{ text: 'Hello', state: 'unconfirmed' }])
    expect(chat.busy).toBe(false)
    expect(api.send).toHaveBeenCalledTimes(1)
  })

  it('keeps the reference id when the person sends again', async () => {
    const chat = useChat()
    await chat.open('abcd1234')
    api.send.mockRejectedValueOnce(new ApiError(429, 'later', null))
    await chat.send('Hello')
    expect(chat.outbox).toMatchObject([{ state: 'failed' }])
    await chat.deliver(chat.outbox[0]!)
    expect(new Set(sent().map(([, id]) => id)).size).toBe(1)
    expect(chat.outbox).toEqual([])
  })
})

describe('reading', () => {
  it('ignores the answer for a conversation that was left meanwhile', async () => {
    const chat = useChat()
    let answer: (value: unknown) => void = () => undefined
    api.history.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    const first = chat.open('abcd1234')
    await vi.waitFor(() => expect(api.history).toHaveBeenCalled())
    api.room.mockResolvedValue(room('efgh5678'))
    await chat.open('efgh5678')
    answer(page([message(99)]))
    await first
    expect(chat.messages.map((item) => item.id)).toEqual([1, 2])
  })

  it('ends when the person is removed from the conversation', async () => {
    const chat = useChat()
    api.poll.mockRejectedValue(new ApiError(404, 'gone', null))
    await chat.open('abcd1234')
    await vi.waitFor(() => expect(chat.error).toMatchObject({ status: 404 }))
    expect(api.poll).toHaveBeenCalledTimes(1)
  })

  it('counts a reaction once', async () => {
    const chat = useChat()
    await chat.open('abcd1234')
    await chat.react(chat.messages[0]!, '👍')
    expect(chat.messages[0]).toMatchObject({ reactions: { '👍': 1 }, reactionsSelf: ['👍'] })
    await chat.react(chat.messages[0]!, '👍')
    expect(chat.messages[0]).toMatchObject({ reactions: {}, reactionsSelf: [] })
  })
})

describe('the list of conversations', () => {
  const rooms = [
    room('old', { id: 1, lastActivity: 1, unreadMessages: 2 }),
    room('new', { id: 2, lastActivity: 9 }),
    room('star', { id: 3, lastActivity: 0, isFavorite: true }),
    room('away', { id: 4, lastActivity: 5, isArchived: true }),
  ]
  const tokens = (list: Room[]) => list.map((item) => item.token)

  it('is sorted and filtered', () => {
    expect(tokens(sortRooms(rooms))).toEqual(['star', 'new', 'away', 'old'])
    expect(tokens(filterRooms(rooms, 'unread', ''))).toEqual(['old'])
    expect(tokens(filterRooms(rooms, 'archived', ''))).toEqual(['away'])
    expect(tokens(filterRooms(rooms, 'all', 'AWA'))).toEqual(['away'])
  })

  it('asks only for changes after the first time, and not twice at once', async () => {
    const store = useRooms()
    api.rooms.mockResolvedValue({ rooms, modifiedBefore: 50 })
    await store.refresh(true)
    expect(api.rooms).toHaveBeenLastCalledWith(undefined)
    api.rooms.mockResolvedValue({ rooms: [room('new', { id: 2, unreadMessages: 1 })], modifiedBefore: 60 })
    await Promise.all([store.refresh(), store.refresh(), store.refresh()])
    await vi.waitFor(() => expect(api.rooms).toHaveBeenCalledTimes(3))
    expect(api.rooms).toHaveBeenCalledWith(50)
    expect(store.byToken.size).toBe(4)
    expect(store.unreadTotal).toBe(2)
  })

  it('keeps a conversation read although an older answer arrives late', async () => {
    const store = useRooms()
    const unread = (last: number) =>
      room('abcd1234', { unreadMessages: 3, lastReadMessage: 1, lastMessage: message(last) })
    store.upsert(unread(4))
    const asked = Date.now()
    store.read('abcd1234', 4)
    expect(store.afterReading(unread(4), asked)).toMatchObject({ unreadMessages: 0, lastReadMessage: 4 })
    expect(store.afterReading(unread(5), asked), 'a new message').toMatchObject({ unreadMessages: 3 })
    expect(store.afterReading(unread(4), Date.now() + 1), 'marked as unread later').toMatchObject({
      unreadMessages: 3,
    })
  })
})
