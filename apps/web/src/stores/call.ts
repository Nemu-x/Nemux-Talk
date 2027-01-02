import {
  CallEngine,
  type CallParticipant,
  type CallStatus,
  type EndReason,
  type LocalMedia,
  type MediaError,
} from '@nemux/call-engine'
import { CallFlag, Permission, type Room, RoomType } from '@nemux/shared'
import { defineStore } from 'pinia'
import { computed, markRaw, ref, shallowRef, watch } from 'vue'
import { t } from '../i18n'
import { errorText } from '../lib/errors'
import { services } from '../lib/services'
import { isGroup } from '../lib/urls'
import { useRealtime } from './realtime'
import { useRooms } from './rooms'
import { useSettings } from './settings'
import { useSounds } from './sounds'
import { useUi } from './ui'

const emptyLocal = (): LocalMedia => ({
  audio: false,
  video: false,
  screen: false,
  speaking: false,
  stream: new MediaStream(),
  screenStream: null,
})
/** Talk pushes a call for 45 seconds. */
const RING_MS = 45_000
/** While it rings, a cancelled call has to go quiet quickly. */
const RING_CHECK_MS = 2500
const CLOSING_MS = 3500
const NO_ANSWER_MS = 15_000

/** What the last screen of a call says. */
export interface FinishedCall {
  token: string
  room: Room | undefined
  reason: Exclude<EndReason, 'left'>
  seconds: number
}

export const useCall = defineStore('call', () => {
  const token = ref('')
  const status = ref<CallStatus>('idle')
  const participants = shallowRef<CallParticipant[]>([])
  const local = shallowRef<LocalMedia>(emptyLocal())
  const startedAt = ref(0)
  const minimized = ref(false)
  const handRaised = ref(false)
  const incoming = shallowRef<Room | null>(null)
  const silenced = ref(false)
  const finished = shallowRef<FinishedCall | null>(null)
  const engine = shallowRef<CallEngine | null>(null)
  const lastError = ref('')
  const active = computed(() => token.value !== '')
  const room = computed(() => useRooms().byToken.get(token.value))
  const dismissed = new Map<string, number>()
  let closing: ReturnType<typeof setTimeout> | undefined
  let ringing: ReturnType<typeof setInterval> | undefined

  const mediaMessage = (error: MediaError) =>
    t(`call.media.${error.problem}`, { device: t(`call.device.${error.kind}`) })

  /** Asks what has to be asked before a call, and then joins it. */
  const asking = shallowRef<{ token: string; video: boolean } | null>(null)
  async function prepare(target: string, video: boolean): Promise<void> {
    const room = useRooms().byToken.get(target)
    const required = services().capabilities.config<number>('call', 'recording-consent', 0)
    if (!active.value && (required === 1 || (required === 2 && room?.recordingConsent === 1)))
      asking.value = { token: target, video }
    else await join(target, { video })
  }
  async function agree(): Promise<void> {
    const wanted = asking.value
    asking.value = null
    if (wanted) await join(wanted.token, { video: wanted.video, recordingConsent: true })
  }

  async function join(
    target: string,
    options: { video: boolean; audio?: boolean; recordingConsent?: boolean },
  ): Promise<void> {
    const ui = useUi()
    if (active.value) {
      if (token.value === target) minimized.value = false
      else ui.toast(t('call.leaveFirst'))
      return
    }
    const rooms = useRooms()
    const realtime = useRealtime()
    const settings = useSettings().values
    closeFinished()
    stopRinging()
    token.value = target
    minimized.value = false
    status.value = 'joining'
    try {
      const { api, user } = services()
      const before = rooms.byToken.get(target)
      const answers = before?.hasCall ?? false
      if (answers) {
        // Joining a call that has just ended would call the other person back.
        const current = await api.room(target)
        rooms.upsert(current)
        if (!current.hasCall) {
          ui.toast(t('call.alreadyEnded'))
          reset()
          return
        }
      }
      if (token.value !== target) return
      await realtime.enter(target)
      if (realtime.joined !== target) throw new Error('Conversation was not joined')
      if (token.value !== target) return
      realtime.pinned = target
      const signaling = await realtime.connection()
      // The access to the TURN server expires, and a window can stay open for days.
      await realtime.refreshSettings(target)
      if (token.value !== target) return
      const info = rooms.byToken.get(target)
      const may = (permission: number) => ((info?.permissions ?? 0) & permission) !== 0
      const instance = markRaw(
        new CallEngine(
          signaling,
          {
            joinCall: (...args) => api.joinCall(...args),
            updateCallFlags: (...args) => api.updateCallFlags(...args),
            leaveCall: (...args) => api.leaveCall(...args),
            inCall: (...args) => api.usersInCall(...args),
            renewSession: (...args) => realtime.renew(...args),
          },
          user.displayName,
        ),
      )
      instance.devices = { ...settings.devices }
      listen(instance, target, info ? !isGroup(info) : false)
      engine.value = instance
      await instance.join(target, {
        audio: (options.audio ?? true) && may(Permission.PublishAudio),
        video: options.video && may(Permission.PublishVideo),
        recordingConsent: options.recordingConsent,
        direct: info?.type === RoomType.OneToOne ? user.id : undefined,
        outgoing: !answers,
        may: { audio: may(Permission.PublishAudio), video: may(Permission.PublishVideo) },
      })
      if (settings.startMuted && engine.value === instance) await instance.setAudio(false)
      void rooms.refresh()
    } catch (error) {
      if (token.value !== target) return
      lastError.value = errorText(error)
      ui.toast(lastError.value, 'error')
      useSounds().play('failed')
      reset()
    }
  }

  function listen(instance: CallEngine, target: string, direct: boolean): void {
    const ui = useUi()
    const sounds = useSounds()
    instance.on('participants', (value) => (participants.value = value))
    instance.on('local', (value) => (local.value = value))
    instance.on('status', (value) => {
      if (value === 'idle') return
      status.value = value
      if (value === 'ringing') sounds.loop('ringback')
      else sounds.stop('ringback')
      if (value === 'connected' && !startedAt.value) {
        startedAt.value = Date.now()
        sounds.play('connected')
      }
      if (value === 'reconnecting') sounds.play('reconnecting')
    })
    instance.on('joined', () => {
      if (!direct && startedAt.value) sounds.play('joined')
    })
    instance.on('departed', () => {
      if (!direct) sounds.play('left')
    })
    instance.on('mediaError', (error) => {
      lastError.value = mediaMessage(error)
      ui.toast(lastError.value, 'error')
    })
    instance.on('forceMuted', () => ui.toast(t('call.forceMuted')))
    instance.on('ended', (reason) => {
      const seconds = startedAt.value ? (Date.now() - startedAt.value) / 1000 : 0
      const ended = room.value
      sounds.stop()
      sounds.play(reason === 'timeout' || reason === 'lost' ? 'failed' : 'ended')
      reset()
      if (reason === 'left') return
      finished.value = { token: target, room: ended, reason, seconds }
      closing = setTimeout(closeFinished, reason === 'timeout' ? NO_ANSWER_MS : CLOSING_MS)
    })
  }

  function closeFinished(): void {
    clearTimeout(closing)
    finished.value = null
  }

  function reset(): void {
    const previous = token.value
    dismissed.set(previous, useRooms().byToken.get(previous)?.callStartTime ?? 0)
    useSounds().stop()
    engine.value?.removeAll()
    engine.value = null
    token.value = ''
    status.value = 'idle'
    participants.value = []
    local.value = emptyLocal()
    startedAt.value = 0
    handRaised.value = false
    useRealtime().pinned = ''
    void useRooms().refresh()
  }

  async function leave(forAll = false): Promise<void> {
    const current = engine.value
    // Also before the connection is there, when nothing has told the server yet.
    if (!current?.active) {
      if (active.value) reset()
      return
    }
    await current.leave(forAll).catch((error) => useUi().toast(errorText(error), 'error'))
  }

  async function guarded(action: () => Promise<void> | undefined): Promise<void> {
    try {
      await action()
    } catch (error) {
      const problem = error as MediaError
      // Closing the browser's own screen picker is a choice, not an error.
      if (problem.kind === 'screen' && problem.problem === 'denied') return
      lastError.value = problem.problem ? mediaMessage(problem) : errorText(error)
      useUi().toast(lastError.value, 'error')
    }
  }

  const toggleAudio = () => guarded(() => engine.value?.setAudio(!local.value.audio))
  const toggleVideo = () => guarded(() => engine.value?.setVideo(!local.value.video))
  const flipCamera = () => guarded(() => engine.value?.flipCamera())
  const toggleScreen = () =>
    guarded(async () => (local.value.screen ? engine.value?.stopScreen() : await engine.value?.startScreen()))
  const switchDevice = (kind: 'audio' | 'video') =>
    guarded(() => engine.value?.switchDevice(kind, { ...useSettings().values.devices }))

  function toggleHand(): void {
    handRaised.value = !handRaised.value
    engine.value?.raiseHand(handRaised.value)
  }

  // --- incoming calls

  function stopRinging(): void {
    clearInterval(ringing)
    useSounds().stop('ringtone')
    incoming.value = null
    silenced.value = false
  }

  function decline(): void {
    if (incoming.value) dismissed.set(incoming.value.token, incoming.value.callStartTime)
    stopRinging()
  }

  /** Stops the sound, while the call can still be answered. */
  function silence(): void {
    silenced.value = true
    useSounds().stop('ringtone')
  }

  function ring(call: Room): void {
    incoming.value = call
    silenced.value = false
    const since = Date.now()
    void useSounds().ring(() => incoming.value?.token === call.token && !silenced.value)
    ringing = setInterval(() => {
      if (Date.now() - since > RING_MS) {
        decline()
        return
      }
      void services()
        .api.room(call.token)
        .then((current) => useRooms().upsert(current))
        .catch(() => undefined)
    }, RING_CHECK_MS)
  }

  /** Closing the window hangs up. Without this the others would wait for a timeout. */
  function leaveWithPage(): void {
    addEventListener('pagehide', () => void leave())
  }

  /** A call rings once, and only if the user wants to be notified about calls there. */
  function watchIncoming(): void {
    const began = Date.now() / 1000
    watch(
      () => useRooms().calls,
      (calls) => {
        const shown = incoming.value
        if (shown && !calls.some((item) => item.token === shown.token)) {
          stopRinging()
          useUi().toast(t('call.missedFrom', { name: shown.displayName }))
        }
        if (active.value || incoming.value) return
        const next = calls.find(
          (item) =>
            item.notificationCalls !== 0 &&
            !item.isArchived &&
            item.callStartTime > began - 60 &&
            dismissed.get(item.token) !== item.callStartTime &&
            item.participantType !== 0,
        )
        if (next) ring(next)
      },
    )
  }

  /** A notification can be older than the call, so the server is asked what is true now. */
  async function openFromNotification(target: string): Promise<void> {
    if (token.value === target || incoming.value?.token === target) return
    const current = await services()
      .api.room(target)
      .catch(() => null)
    if (!current) return
    useRooms().upsert(current)
    if (active.value || incoming.value) return
    if (current.hasCall) ring(current)
    else useUi().toast(t('call.alreadyEnded'))
  }

  const isVideo = (item: Room) => (item.callFlag & CallFlag.WithVideo) !== 0

  return {
    token, status, participants, local, startedAt, minimized, handRaised, incoming, silenced, finished, engine,
    active, room, lastError, asking,
    prepare, agree, join, leave, toggleAudio, toggleVideo, flipCamera, toggleScreen, toggleHand, switchDevice,
    decline, silence, watchIncoming, leaveWithPage, openFromNotification, closeFinished, isVideo,
  } // prettier-ignore
})
