import { type Room, RoomType } from '@nemux/shared'
import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import { services } from '../lib/services'
import { isGroup } from '../lib/urls'

export type RoomFilter = 'all' | 'unread' | 'groups' | 'archived'

const ACTIVE_MS = 20_000
const HIDDEN_MS = 90_000
/** Deletions are invisible to "modifiedSince", so a full list is loaded now and then. */
const FULL_EVERY_MS = 5 * 60_000

export function sortRooms(rooms: Iterable<Room>): Room[] {
  return [...rooms].sort(
    (a, b) => Number(b.isFavorite) - Number(a.isFavorite) || b.lastActivity - a.lastActivity || b.id - a.id,
  )
}

export function filterRooms(rooms: Room[], filter: RoomFilter, query: string): Room[] {
  const needle = query.trim().toLocaleLowerCase()
  return rooms.filter((room) => {
    if (needle) return room.displayName.toLocaleLowerCase().includes(needle)
    if (filter === 'archived') return room.isArchived
    if (room.isArchived) return false
    if (filter === 'unread') return room.unreadMessages > 0
    return filter === 'groups' ? isGroup(room) : true
  })
}

export const useRooms = defineStore('rooms', () => {
  const byToken = shallowRef(new Map<string, Room>())
  const loaded = ref(false)
  const error = shallowRef<unknown>(null)
  const sorted = computed(() => sortRooms(byToken.value.values()))
  const unreadTotal = computed(() =>
    sorted.value.reduce((sum, room) => sum + (room.isArchived || !room.unreadMessages ? 0 : 1), 0),
  )
  const calls = computed(() => sorted.value.filter((room) => room.hasCall))

  let modifiedSince = 0
  let lastFull = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let running: Promise<void> | null = null
  let again = false

  function upsert(...rooms: Room[]): void {
    const next = new Map(byToken.value)
    rooms.forEach((room) => next.set(room.token, room))
    byToken.value = next
  }

  function patch(token: string, change: Partial<Room>): void {
    const room = byToken.value.get(token)
    if (room) upsert({ ...room, ...change })
  }

  /** What was read in this window, and when. */
  const reads = new Map<string, { at: number; change: Partial<Room> }>()
  function read(token: string, lastReadMessage: number): void {
    const change = { unreadMessages: 0, unreadMention: false, unreadMentionDirect: false, lastReadMessage }
    reads.set(token, { at: Date.now(), change })
    patch(token, change)
  }
  /** An answer to a question from before the reading would show the messages as unread again. */
  function afterReading(room: Room, asked: number): Room {
    const known = reads.get(room.token)
    if (!known || known.at < asked) return room
    return (room.lastMessage?.id ?? 0) > known.change.lastReadMessage! ? room : { ...room, ...known.change }
  }

  function remove(token: string): void {
    const next = new Map(byToken.value)
    next.delete(token)
    byToken.value = next
  }

  async function load(full: boolean): Promise<void> {
    const started = Date.now()
    const complete = full || !modifiedSince || started - lastFull > FULL_EVERY_MS
    try {
      const result = await services().api.rooms(complete ? undefined : modifiedSince)
      const answer = result.rooms.map((room) => afterReading(room, started))
      if (complete) {
        byToken.value = new Map(answer.map((room) => [room.token, room]))
        lastFull = started
      } else if (answer.length) {
        upsert(...answer)
      }
      modifiedSince = result.modifiedBefore
      error.value = null
      loaded.value = true
    } catch (reason) {
      error.value = reason
    }
  }

  /** Overlapping requests are merged into at most one running and one following. */
  function refresh(full = false): Promise<void> {
    if (running) {
      again = true
      return running
    }
    running = load(full).finally(() => {
      running = null
      if (again) {
        again = false
        void refresh()
      }
    })
    return running
  }

  function schedule(): void {
    clearTimeout(timer)
    timer = setTimeout(
      () => void refresh().finally(schedule),
      (document.hidden ? HIDDEN_MS : ACTIVE_MS) * (0.9 + Math.random() * 0.2),
    )
  }

  function start(): void {
    void refresh(true).finally(schedule)
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) void refresh()
      schedule()
    })
    addEventListener('online', () => void refresh())
  }

  const findOneToOne = (userId: string): Room | undefined =>
    sorted.value.find((room) => room.type === RoomType.OneToOne && room.name === userId)

  return {
    byToken, sorted, loaded, error, unreadTotal, calls,
    start, refresh, upsert, patch, read, afterReading, remove, findOneToOne,
  } // prettier-ignore
})
