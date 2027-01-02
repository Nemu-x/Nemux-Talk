import type { ChatMessage, Meeting, Room } from '@nemux/shared'
import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import { services } from '../lib/services'
import { isOver } from '../lib/calls'
import { useRooms } from './rooms'

const ROOMS = 15
const PARALLEL = 3
const MESSAGES = 100

/**
 * Talk has no list of calls. What the page shows comes from the latest messages of the latest
 * conversations, is only kept in memory, and is never called complete.
 */
export const useHistory = defineStore('history', () => {
  const meetings = shallowRef<Meeting[]>([])
  const byRoom = shallowRef(new Map<string, { last: number; calls: ChatMessage[] }>())
  const busy = ref(false)

  const calls = computed(() => {
    const rooms = useRooms()
    const seen = new Map<number, { room: Room; message: ChatMessage }>()
    for (const [token, entry] of byRoom.value) {
      const room = rooms.byToken.get(token)
      if (room) for (const message of entry.calls) seen.set(message.id, { room, message })
    }
    for (const room of rooms.sorted)
      if (room.lastMessage && isOver(room.lastMessage))
        seen.set(room.lastMessage.id, { room, message: room.lastMessage })
    return [...seen.values()].sort((a, b) => b.message.timestamp - a.message.timestamp).slice(0, 60)
  })

  async function loadMeetings(): Promise<void> {
    const { api, capabilities } = services()
    if (!capabilities.has('dashboard-event-rooms')) return
    meetings.value = await api.meetings().catch(() => meetings.value)
  }

  async function load(): Promise<void> {
    if (busy.value) return
    busy.value = true
    const { api } = services()
    void loadMeetings()
    const waiting = useRooms()
      .sorted.filter((room) => !room.isArchived && !room.remoteServer && room.lastMessage)
      .sort((a, b) => b.lastActivity - a.lastActivity)
      .slice(0, ROOMS)
      // Nothing new since the last look.
      .filter((room) => byRoom.value.get(room.token)?.last !== room.lastMessage?.id)
    const work = async () => {
      for (let room = waiting.shift(); room; room = waiting.shift()) {
        const { token, lastMessage } = room
        const page = await api
          .history(token, { limit: MESSAGES, includeLast: true })
          .catch(() => null)
        if (!page) continue
        byRoom.value = new Map(byRoom.value).set(token, {
          last: lastMessage?.id ?? 0,
          calls: page.messages.filter(isOver),
        })
      }
    }
    await Promise.all(Array.from({ length: PARALLEL }, work))
    busy.value = false
  }
  return { meetings, calls, busy, load, loadMeetings }
})
