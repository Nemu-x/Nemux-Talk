import {
  CallEngine,
  type CallParticipant,
  type CallStatus,
  type LocalMedia,
  type MediaError,
} from '@nemux/call-engine'
import { CallFlag, type Room } from '@nemux/shared'
import { defineStore } from 'pinia'
import { computed, markRaw, ref, shallowRef, watch } from 'vue'
import { t } from '../i18n'
import { errorText } from '../lib/errors'
import { services } from '../lib/services'
import { useRealtime } from './realtime'
import { useRooms } from './rooms'
import { useSettings } from './settings'
import { useUi } from './ui'

const emptyLocal = (): LocalMedia => ({
  audio: false,
  video: false,
  screen: false,
  speaking: false,
  stream: new MediaStream(),
  screenStream: null,
})

export const useCall = defineStore('call', () => {
  const token = ref('')
  const status = ref<CallStatus>('idle')
  const participants = shallowRef<CallParticipant[]>([])
  const local = shallowRef<LocalMedia>(emptyLocal())
  const startedAt = ref(0)
  const minimized = ref(false)
  const handRaised = ref(false)
  const incoming = ref<Room | null>(null)
  const engine = shallowRef<CallEngine | null>(null)
  const active = computed(() => token.value !== '')
  const room = computed(() => useRooms().byToken.get(token.value))
  const dismissed = new Map<string, number>()

  const mediaMessage = (error: MediaError) =>
    t(`call.media.${error.problem}`, { device: t(`call.device.${error.kind}`) })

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
    const realtime = useRealtime()
    token.value = target
    minimized.value = false
    incoming.value = null
    status.value = 'joining'
    try {
      await realtime.enter(target)
      if (realtime.joined !== target) throw new Error('Conversation was not joined')
      realtime.pinned = target
      const signaling = await realtime.connection()
      const { api, user } = services()
      const instance = markRaw(
        new CallEngine(
          signaling,
          {
            joinCall: (...args) => api.joinCall(...args),
            updateCallFlags: (...args) => api.updateCallFlags(...args),
            leaveCall: (...args) => api.leaveCall(...args),
          },
          user.displayName,
        ),
      )
      instance.devices = { ...useSettings().values.devices }
      instance.on('participants', (value) => (participants.value = value))
      instance.on('local', (value) => (local.value = value))
      instance.on('status', (value) => {
        status.value = value
        if (value === 'connected') startedAt.value ||= Date.now()
      })
      instance.on('mediaError', (error) => ui.toast(mediaMessage(error), 'error'))
      instance.on('forceMuted', () => ui.toast(t('call.forceMuted')))
      instance.on('ended', (reason) => {
        ui.toast(t(`call.ended.${reason}`))
        reset()
      })
      engine.value = instance
      await instance.join(target, {
        audio: options.audio ?? true,
        video: options.video,
        recordingConsent: options.recordingConsent,
      })
      void useRooms().refresh()
    } catch (error) {
      ui.toast(errorText(error), 'error')
      reset()
    }
  }

  function reset(): void {
    const previous = token.value
    dismissed.set(previous, useRooms().byToken.get(previous)?.callStartTime ?? 0)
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
    await engine.value?.leave(forAll).catch((error) => useUi().toast(errorText(error), 'error'))
  }

  async function guarded(action: () => Promise<void> | undefined): Promise<void> {
    try {
      await action()
    } catch (error) {
      const problem = error as MediaError
      // Closing the browser's own screen picker is a choice, not an error.
      if (problem.kind === 'screen' && problem.problem === 'denied') return
      useUi().toast(problem.problem ? mediaMessage(problem) : errorText(error), 'error')
    }
  }

  const toggleAudio = () => guarded(() => engine.value?.setAudio(!local.value.audio))
  const toggleVideo = () => guarded(() => engine.value?.setVideo(!local.value.video))
  const flipCamera = () => guarded(() => engine.value?.flipCamera())
  const toggleScreen = () =>
    guarded(async () => (local.value.screen ? engine.value?.stopScreen() : await engine.value?.startScreen()))

  function toggleHand(): void {
    handRaised.value = !handRaised.value
    engine.value?.raiseHand(handRaised.value)
  }

  function decline(): void {
    if (incoming.value) dismissed.set(incoming.value.token, incoming.value.callStartTime)
    incoming.value = null
  }

  /** A call rings once, and only if the user wants to be notified about calls there. */
  function watchIncoming(): void {
    const began = Date.now() / 1000
    watch(
      () => useRooms().calls,
      (calls) => {
        if (incoming.value && !calls.some((item) => item.token === incoming.value?.token))
          incoming.value = null
        if (active.value || incoming.value) return
        incoming.value =
          calls.find(
            (item) =>
              item.notificationCalls !== 0 &&
              !item.isArchived &&
              item.callStartTime > began - 60 &&
              dismissed.get(item.token) !== item.callStartTime &&
              item.participantType !== 0,
          ) ?? null
      },
    )
  }

  const isVideo = (item: Room) => (item.callFlag & CallFlag.WithVideo) !== 0

  return {
    token, status, participants, local, startedAt, minimized, handRaised, incoming, engine, active, room,
    join, leave, toggleAudio, toggleVideo, flipCamera, toggleScreen, toggleHand, decline, watchIncoming, isVideo,
  } // prettier-ignore
})
