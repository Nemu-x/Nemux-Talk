<script setup lang="ts">
import {
  Hand, MessageCircle, Mic, MicOff, Minimize2, MonitorUp, MonitorX, PhoneOff, SwitchCamera, Video, VideoOff,
  Volume2, VolumeX,
} from '@lucide/vue' // prettier-ignore
import { type CallParticipant, screenShareSupported } from '@nemux/call-engine'
import { MODERATOR_TYPES, Permission } from '@nemux/shared'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { formatDuration, t } from '../i18n'
import { services } from '../lib/services'
import { isGroup } from '../lib/urls'
import { useCall } from '../stores/call'
import { useSettings } from '../stores/settings'
import AvatarImage from './AvatarImage.vue'
import VideoTile from './VideoTile.vue'

const call = useCall()
const settings = useSettings()
const router = useRouter()
const now = ref(Date.now())
const soundBlocked = ref(false)
const cameras = ref(0)
const timer = setInterval(() => (now.value = Date.now()), 1000)

const shared = computed(() => call.participants.find((person) => person.screen))
/** The most recent speakers come first, so they stay visible in large calls. */
const people = computed(() => [...call.participants].sort((a, b) => Number(b.speaking) - Number(a.speaking)))
const columns = computed(() => Math.ceil(Math.sqrt(Math.min(people.value.length, 16))) || 1)
const statusText = computed(() => {
  if (call.status === 'connected' && call.startedAt) {
    return formatDuration((now.value - call.startedAt) / 1000)
  }
  // Somebody is there already, only the media is missing.
  if (call.status === 'waiting' && call.participants.length) return t('call.status.connecting')
  return t(`call.status.${call.status === 'idle' ? 'joining' : call.status}`)
})
const may = (permission: number) => ((call.room?.permissions ?? 0) & permission) !== 0
const canEndAll = computed(
  () => call.room && isGroup(call.room) && MODERATOR_TYPES.includes(call.room.participantType),
)
const nameOf = (person: CallParticipant) => person.name || t('common.unknown')

const elements = new Map<string, HTMLAudioElement>()
function bindAudio(element: unknown, person: CallParticipant) {
  if (!(element instanceof HTMLAudioElement)) {
    elements.delete(person.sessionId)
    return
  }
  elements.set(person.sessionId, element)
  if (element.srcObject === person.stream || !person.stream) return
  element.srcObject = person.stream
  const sink = settings.values.outputDeviceId
  if (sink && 'setSinkId' in element) void element.setSinkId(sink).catch(() => undefined)
  element.play().catch((error: DOMException) => {
    if (error.name === 'NotAllowedError') soundBlocked.value = true
  })
}
async function unlock() {
  await Promise.allSettled([...elements.values()].map((element) => element.play()))
  soundBlocked.value = false
}

// A sleeping phone would suspend the page and with it the call.
let wakeLock: WakeLockSentinel | null = null
async function keepAwake() {
  if (!document.hidden && 'wakeLock' in navigator) {
    wakeLock = await navigator.wakeLock.request('screen').catch(() => null)
  }
}
const beforeUnload = (event: BeforeUnloadEvent) => event.preventDefault()
onMounted(async () => {
  addEventListener('beforeunload', beforeUnload)
  document.addEventListener('visibilitychange', keepAwake)
  await keepAwake()
  const devices = await navigator.mediaDevices?.enumerateDevices().catch(() => [])
  cameras.value = devices?.filter((device) => device.kind === 'videoinput').length ?? 0
})
onBeforeUnmount(() => {
  clearInterval(timer)
  removeEventListener('beforeunload', beforeUnload)
  document.removeEventListener('visibilitychange', keepAwake)
  void wakeLock?.release()
})
function openChat() {
  call.minimized = true
  void router.push({ name: 'chat', params: { token: call.token } })
}
</script>

<template>
  <section
    class="call"
    :class="{ minimized: call.minimized }"
    :aria-label="t('call.audio')"
    data-testid="call"
  >
    <audio
      v-for="person in call.participants"
      :key="person.sessionId"
      :ref="(el) => bindAudio(el, person)"
      autoplay
      :muted="person.locallyMuted"
    />

    <button v-if="call.minimized" class="bar" @click="call.minimized = false">
      <span class="ellipsis grow">{{ call.room?.displayName }}</span><span>{{ statusText }}</span>
    </button>
    <template v-else>
      <header>
        <AvatarImage v-if="call.room" :room="call.room" :size="40" />
        <div class="grow">
          <h2 class="ellipsis">{{ call.room?.displayName }}</h2>
          <p class="small" role="status" data-testid="call-status" :data-status="call.status">
            {{ statusText }}
          </p>
        </div>
        <button class="icon-btn" :aria-label="t('call.chat')" @click="openChat">
          <MessageCircle :size="21" />
        </button>
        <button class="icon-btn" :aria-label="t('call.minimize')" @click="call.minimized = true">
          <Minimize2 :size="20" />
        </button>
      </header>
      <button v-if="soundBlocked" class="btn primary unlock" @click="unlock">
        {{ t('call.playSound') }}
      </button>

      <div class="stage" :class="{ sharing: shared }">
        <VideoTile
          v-if="shared"
          class="screen"
          :stream="shared.screen"
          :name="nameOf(shared)"
          video
          contain
        />
        <div class="grid" :style="{ '--columns': columns }">
          <VideoTile
            v-for="person in people"
            :key="person.sessionId"
            :stream="person.stream"
            :name="nameOf(person)"
            :user-id="person.userId"
            :video="person.video"
            :audio="person.audio"
            :speaking="person.speaking"
            :hand="person.handRaised"
          >
            <button
              class="mute"
              :aria-label="t(person.locallyMuted ? 'call.unmuteLocal' : 'call.muteLocal')"
              :aria-pressed="person.locallyMuted"
              @click="call.engine?.muteLocally(person.sessionId, !person.locallyMuted)"
            >
              <component :is="person.locallyMuted ? VolumeX : Volume2" :size="17" />
            </button>
          </VideoTile>
          <div v-if="!people.length && call.room" class="alone">
            <AvatarImage :room="call.room" :size="120" />
          </div>
        </div>
        <VideoTile
          class="self"
          :stream="call.local.screen ? call.local.screenStream : call.local.stream"
          :name="t('common.you')"
          :user-id="services().user.id"
          :video="call.local.video || call.local.screen"
          :audio="call.local.audio"
          :speaking="call.local.speaking"
          :mirrored="!call.local.screen && settings.values.devices.facingMode !== 'environment'"
          :contain="call.local.screen"
        />
      </div>

      <footer>
        <button
          v-if="may(Permission.PublishAudio)"
          class="control"
          :class="{ off: !call.local.audio }"
          :aria-label="t(call.local.audio ? 'call.mute' : 'call.unmute')"
          data-testid="toggle-audio"
          @click="call.toggleAudio"
        >
          <component :is="call.local.audio ? Mic : MicOff" :size="23" />
        </button>
        <button
          v-if="may(Permission.PublishVideo)"
          class="control"
          :class="{ off: !call.local.video }"
          :aria-label="t(call.local.video ? 'call.cameraOff' : 'call.cameraOn')"
          data-testid="toggle-video"
          @click="call.toggleVideo"
        >
          <component :is="call.local.video ? Video : VideoOff" :size="23" />
        </button>
        <button
          v-if="call.local.video && cameras > 1"
          class="control"
          :aria-label="t('call.flip')"
          @click="call.flipCamera"
        >
          <SwitchCamera :size="22" />
        </button>
        <button
          v-if="screenShareSupported() && may(Permission.PublishScreen)"
          class="control"
          :aria-label="t(call.local.screen ? 'call.stopShare' : 'call.share')"
          @click="call.toggleScreen"
        >
          <component :is="call.local.screen ? MonitorX : MonitorUp" :size="22" />
        </button>
        <button
          class="control"
          :aria-pressed="call.handRaised"
          :aria-label="t(call.handRaised ? 'call.lowerHand' : 'call.raiseHand')"
          @click="call.toggleHand"
        >
          <Hand :size="22" />
        </button>
        <button
          class="control end"
          :aria-label="t('call.leave')"
          data-testid="leave-call"
          @click="call.leave()"
        >
          <PhoneOff :size="23" />
        </button>
        <button v-if="canEndAll" class="btn end-all" @click="call.leave(true)">{{ t('call.endAll') }}</button>
      </footer>
    </template>
  </section>
</template>

<style scoped>
.call {
  position: fixed;
  inset: 0;
  z-index: 40;
  display: flex;
  flex-direction: column;
  color: #f1f4fb;
  background: #0b0f18;
}
.call.minimized {
  inset: calc(env(safe-area-inset-top) + 4px) 12px auto;
  max-width: 420px;
  margin-inline: auto;
  border-radius: 14px;
  background: none;
}
.bar {
  display: flex;
  gap: 12px;
  min-height: 44px;
  align-items: center;
  padding: 0 16px;
  background: #146c3f;
  color: #fff;
}
header {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: calc(10px + env(safe-area-inset-top)) max(14px, env(safe-area-inset-right)) 10px
    max(14px, env(safe-area-inset-left));
}
.icon-btn:hover:not(:disabled) {
  background: rgb(255 255 255 / 14%);
}
.unlock {
  margin: 0 auto 8px;
}
.stage {
  position: relative;
  display: flex;
  flex: 1;
  gap: 10px;
  min-height: 0;
  padding: 0 12px;
}
.screen {
  flex: 3;
}
.grid {
  display: grid;
  flex: 1;
  grid-template-columns: repeat(var(--columns), minmax(0, 1fr));
  grid-auto-rows: minmax(120px, 1fr);
  gap: 10px;
  min-width: 0;
  overflow-y: auto;
}
.sharing .grid {
  grid-template-columns: 1fr;
}
.alone {
  display: grid;
  place-items: center;
}
.self {
  position: absolute;
  inset-inline-end: 22px;
  bottom: 10px;
  width: clamp(110px, 20vw, 220px);
  aspect-ratio: 4 / 3;
}
.mute {
  display: inline-grid;
  place-items: center;
  min-width: 32px;
  min-height: 32px;
}
footer {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 12px;
  padding: 14px 14px calc(14px + env(safe-area-inset-bottom));
}
.control {
  display: grid;
  place-items: center;
  width: 54px;
  height: 54px;
  border-radius: 50%;
  background: #253049;
}
.control.off,
.control[aria-pressed='true'] {
  background: #f1f4fb;
  color: #0b0f18;
}
.control.end {
  background: #d32f45;
}
.end-all {
  align-self: center;
  color: #ff9aa5;
  background: none;
  border-color: #59303a;
}
@media (max-width: 767px) and (orientation: portrait) {
  .stage.sharing {
    flex-direction: column;
  }
  .grid {
    grid-template-columns: repeat(min(var(--columns), 2), minmax(0, 1fr));
  }
}
@media (max-height: 480px) {
  .call:not(.minimized) footer {
    padding-block: 6px;
  }
  .control {
    width: 46px;
    height: 46px;
  }
}
</style>
