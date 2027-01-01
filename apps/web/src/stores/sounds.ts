import { defineStore } from 'pinia'
import { shallowRef, watch } from 'vue'
import { services } from '../lib/services'
import { isGroup } from '../lib/urls'
import { type SoundName, SoundPlayer } from '../lib/sounds'
import { router } from '../router'
import { useRooms } from './rooms'
import { useSettings } from './settings'

const STATUS = '/apps/user_status/api/v1/user_status'
const STATUS_AGE_MS = 60_000
const NOTIFY_MENTION = 2
const NOTIFY_NEVER = 3

/** Decides when the app may make a noise; how it sounds is up to the player. */
export const useSounds = defineStore('sounds', () => {
  const settings = useSettings()
  const status = shallowRef({ value: '', at: 0 })
  const player = new SoundPlayer(
    () => settings.values.sounds,
    () => services().config.features.sounds,
  )

  async function quiet(): Promise<boolean> {
    if (Date.now() - status.value.at > STATUS_AGE_MS) {
      const value = await services()
        .http.ocs<{ status?: string }>('GET', STATUS, { timeoutMs: 2000, retries: 0 })
        .then(({ data }) => data.status ?? '')
        // Without the status app nobody can ask not to be disturbed.
        .catch(() => '')
      status.value = { value, at: Date.now() }
    }
    return status.value.value === 'dnd'
  }

  /** Talk has its own switch for the sounds of calls, which counts here as well. */
  const talkAllows = () => services().capabilities.config('call', 'play-sounds', true)

  async function ring(still: () => boolean): Promise<void> {
    if (!talkAllows() || (await quiet()) || !still()) return
    player.loop('ringtone', true)
  }

  /** New messages sound only where the system shows no notification: in front of the person. */
  function watchMessages(): void {
    const rooms = useRooms()
    let known: Map<string, number> | null = null
    watch(
      () => rooms.byToken,
      (list) => {
        const before = known
        known = new Map([...list.values()].map((room) => [room.token, room.lastMessage?.id ?? 0]))
        if (!before || !document.hasFocus()) return
        const route = router.currentRoute.value
        const fresh = [...list.values()].filter(
          (room) =>
            (room.lastMessage?.id ?? 0) > (before.get(room.token) ?? 0) &&
            room.unreadMessages > 0 &&
            !room.isArchived &&
            !room.lastMessage?.systemMessage &&
            room.lastMessage?.actorId !== services().user.id &&
            room.notificationLevel !== NOTIFY_NEVER &&
            (room.notificationLevel !== NOTIFY_MENTION || room.unreadMention) &&
            !(route.name === 'chat' && route.params.token === room.token),
        )
        if (!fresh.length) return
        // In a conversation of two, Talk counts every message as a mention.
        const name = fresh.some((room) => room.unreadMention && isGroup(room)) ? 'mention' : 'message'
        void quiet().then((silent) => {
          // A call that rings is more important, and two melodies at once are noise.
          if (!silent && !player.active.length) player.play(name)
        })
      },
    )
  }

  function start(): void {
    player.watchGestures()
    watchMessages()
  }

  return {
    start,
    ring,
    play: (name: SoundName) => player.play(name),
    preview: (name: SoundName) => player.preview(name),
    stopPreview: () => player.stopPreview(),
    loop: (name: 'ringtone' | 'ringback') => player.loop(name),
    isRinging: () => player.active.includes('ringtone'),
    stop: (...names: SoundName[]) => player.stop(...names),
    /** The own status was changed in this window. */
    statusChanged: (value: string) => (status.value = { value, at: Date.now() }),
  }
})
