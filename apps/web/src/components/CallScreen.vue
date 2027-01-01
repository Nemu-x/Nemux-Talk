<script setup lang="ts">
import {
  Hand, LayoutGrid, LoaderCircle, Maximize, MessageCircle, Mic, MicOff, Minimize, Minimize2, MonitorUp, MonitorX, PhoneOff, RectangleHorizontal,
  Settings2, Signal, SignalLow, SignalMedium, SwitchCamera, Users, Video, VideoOff, Volume2, VolumeX,
} from '@lucide/vue' // prettier-ignore
import { type CallParticipant, screenShareSupported } from '@nemux/call-engine'
import { MODERATOR_TYPES, Permission } from '@nemux/shared'
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { formatDuration, t } from '../i18n'
import { closeWithBack } from '../lib/back'
import { services } from '../lib/services'
import { isGroup } from '../lib/urls'
import { useCall } from '../stores/call'
import { useSettings } from '../stores/settings'
import AvatarImage from './AvatarImage.vue'
import DeviceSelects from './DeviceSelects.vue'
import RemoteAudio from './RemoteAudio.vue'
import VideoTile from './VideoTile.vue'

const call = useCall()
const settings = useSettings()
const router = useRouter()
const { features } = services().config
const now = ref(Date.now())
const soundBlocked = ref(false)
const cameras = ref(0)
const timer = setInterval(() => (now.value = Date.now()), 1000)

const shared = computed(() => call.participants.find((person) => person.screen))
/** One panel at a time: on a phone there is only room for one. */
const side = ref<'people' | 'devices' | ''>('')
const toggleSide = (name: 'people' | 'devices') => (side.value = side.value === name ? '' : name)
closeWithBack(
  () => !call.minimized,
  () => (call.minimized = true),
  true,
)
closeWithBack(
  () => side.value !== '',
  () => (side.value = ''),
)

// The whole page goes full screen, so a message or another call can still be seen.
const canFullscreen = document.fullscreenEnabled
const fullscreen = ref(document.fullscreenElement !== null)
const onFullscreen = () => (fullscreen.value = document.fullscreenElement !== null)
function toggleFullscreen() {
  const change = fullscreen.value ? document.exitFullscreen() : document.documentElement.requestFullscreen()
  void change.catch(() => undefined)
}
watch(
  () => call.minimized,
  (minimized) => {
    if (!minimized) return
    side.value = ''
    if (fullscreen.value) toggleFullscreen()
  },
)
const layout = ref<'grid' | 'speaker'>('grid')
/** Stays with the last one who spoke, so that the picture does not jump in every pause. */
const speaker = ref('')
watch(
  () => call.participants.find((person) => person.speaking)?.sessionId,
  (id) => {
    if (id) speaker.value = id
  },
)
/** The most recent speakers come first, so they stay visible in large calls. */
const people = computed(() => {
  const all = [...call.participants]
  if (all.length > 16 || layout.value === 'speaker')
    all.sort((a, b) => Number(b.sessionId === speaker.value) - Number(a.sessionId === speaker.value))
  return layout.value === 'speaker' ? all.slice(0, 1) : all
})
const columns = computed(() => Math.ceil(Math.sqrt(Math.min(people.value.length, 16))) || 1)
const ringing = computed(() => call.status === 'ringing')
const statusText = computed(() =>
  call.status === 'connected' && call.startedAt
    ? formatDuration((now.value - call.startedAt) / 1000)
    : t(`call.status.${call.status === 'idle' ? 'joining' : call.status}`),
)

// --- quality of the connection, from the lost packets and the delay
const quality = ref<'good' | 'medium' | 'low' | null>(null)
let last = { lost: 0, packets: 0 }
async function measure() {
  const stats = (await call.engine?.stats().catch(() => null)) ?? []
  if (call.status !== 'connected' || !stats.length) {
    quality.value = null
    return
  }
  const received = stats.filter((item) => item.direction === 'receive')
  const sum = (pick: (item: (typeof stats)[number]) => number) =>
    received.reduce((total, item) => total + pick(item), 0)
  const current = { lost: sum((item) => item.lost), packets: sum((i) => i.audio.packets + i.video.packets) }
  const [lost, packets] = [current.lost - last.lost, current.packets - last.packets]
  last = current
  const loss = packets > 0 && lost > 0 ? lost / (lost + packets) : 0
  const delay = Math.max(0, ...stats.map((item) => item.roundTripMs ?? 0))
  quality.value = loss > 0.08 || delay > 600 ? 'low' : loss > 0.025 || delay > 300 ? 'medium' : 'good'
}
const measuring = setInterval(() => void measure(), 4000)
const may = (permission: number) => ((call.room?.permissions ?? 0) & permission) !== 0
const canEndAll = computed(
  () => call.room && isGroup(call.room) && MODERATOR_TYPES.includes(call.room.participantType),
)
const nameOf = (person: CallParticipant) => person.name || t('common.unknown')

const sounds = useTemplateRef<InstanceType<typeof RemoteAudio>[]>('sounds')
function unlock() {
  soundBlocked.value = false
  sounds.value?.forEach((item) => void item.play())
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
  document.addEventListener('fullscreenchange', onFullscreen)
  document.addEventListener('visibilitychange', keepAwake)
  await keepAwake()
  const devices = await navigator.mediaDevices?.enumerateDevices().catch(() => [])
  cameras.value = devices?.filter((device) => device.kind === 'videoinput').length ?? 0
})
onBeforeUnmount(() => {
  clearInterval(timer)
  clearInterval(measuring)
  removeEventListener('beforeunload', beforeUnload)
  document.removeEventListener('fullscreenchange', onFullscreen)
  if (fullscreen.value) void document.exitFullscreen().catch(() => undefined)
  document.removeEventListener('visibilitychange', keepAwake)
  void wakeLock?.release()
})
async function openChat() {
  await router.push({ name: 'chat', params: { token: call.token } })
  call.minimized = true
}
</script>

<template>
  <section
    class="call"
    :class="{ minimized: call.minimized }"
    :aria-label="t('call.audio')"
    data-testid="call"
  >
    <RemoteAudio
      v-for="person in call.participants"
      :key="person.sessionId"
      ref="sounds"
      :stream="person.stream"
      :muted="person.locallyMuted"
      :sink="settings.values.outputDeviceId"
      @blocked="soundBlocked = true"
    />

    <button v-if="call.minimized" class="bar" @click="call.minimized = false">
      <component :is="call.local.audio ? Mic : MicOff" :size="17" aria-hidden="true" />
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
        <span
          v-if="quality"
          class="quality"
          :class="quality"
          role="img"
          :aria-label="t(`call.quality.${quality}`)"
          :title="t(`call.quality.${quality}`)"
        >
          <component
            :is="quality === 'good' ? Signal : quality === 'medium' ? SignalMedium : SignalLow"
            :size="20"
          />
        </span>
        <button
          v-if="call.participants.length > 1"
          class="icon-btn"
          :aria-label="t(layout === 'grid' ? 'call.layoutSpeaker' : 'call.layoutGrid')"
          @click="layout = layout === 'grid' ? 'speaker' : 'grid'"
        >
          <component :is="layout === 'grid' ? RectangleHorizontal : LayoutGrid" :size="20" />
        </button>
        <button
          class="icon-btn"
          :aria-label="t('info.participants')"
          :aria-pressed="side === 'people'"
          data-testid="call-people"
          @click="toggleSide('people')"
        >
          <Users :size="20" />
          <span v-if="call.participants.length > 1" class="count">{{ call.participants.length + 1 }}</span>
        </button>
        <button
          v-if="canFullscreen"
          class="icon-btn wide"
          :aria-label="t(fullscreen ? 'call.exitFullscreen' : 'call.fullscreen')"
          @click="toggleFullscreen"
        >
          <component :is="fullscreen ? Minimize : Maximize" :size="20" />
        </button>
        <button class="icon-btn" :aria-label="t('call.chat')" @click="openChat">
          <MessageCircle :size="21" />
        </button>
        <button
          class="icon-btn"
          :aria-label="t('call.minimize')"
          data-testid="call-minimize"
          @click="call.minimized = true"
        >
          <Minimize2 :size="20" />
        </button>
      </header>
      <button v-if="soundBlocked" class="btn primary unlock" @click="unlock">
        {{ t('call.playSound') }}
      </button>

      <p v-if="call.status === 'reconnecting'" class="notice" role="alert">
        <LoaderCircle class="spin" :size="18" aria-hidden="true" /> {{ t('call.status.reconnecting') }}
      </p>
      <p v-else-if="quality === 'low'" class="notice" role="status">
        <SignalLow :size="18" aria-hidden="true" />
        {{ t(call.local.video ? 'call.quality.hintVideo' : 'call.quality.low') }}
      </p>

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
            <p v-if="ringing" class="calling">{{ t('call.status.ringing') }}</p>
          </div>
        </div>
        <aside v-if="side === 'devices'" class="people" :aria-label="t('call.devices')">
          <DeviceSelects />
        </aside>
        <aside v-if="side === 'people'" class="people" :aria-label="t('info.participants')">
          <ul class="list">
            <li class="person">
              <AvatarImage :user-id="services().user.id" :name="services().user.displayName" :size="34" />
              <span class="grow ellipsis">{{ t('common.you') }}</span>
              <component :is="call.local.audio ? Mic : MicOff" :size="17" />
              <component :is="call.local.video ? Video : VideoOff" :size="17" />
            </li>
            <li v-for="person in call.participants" :key="person.sessionId" class="person">
              <AvatarImage :user-id="person.userId" :name="nameOf(person)" :size="34" />
              <span class="grow ellipsis">{{ nameOf(person) }}</span>
              <Hand v-if="person.handRaised" :size="17" />
              <component :is="person.audio ? Mic : MicOff" :size="17" />
              <component :is="person.video ? Video : VideoOff" :size="17" />
            </li>
          </ul>
        </aside>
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
          v-if="features.videoCalls && may(Permission.PublishVideo)"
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
          v-if="features.screenShare && screenShareSupported() && may(Permission.PublishScreen)"
          class="control"
          :aria-label="t(call.local.screen ? 'call.stopShare' : 'call.share')"
          @click="call.toggleScreen"
        >
          <component :is="call.local.screen ? MonitorX : MonitorUp" :size="22" />
        </button>
        <button
          v-if="!ringing"
          class="control"
          :aria-pressed="call.handRaised"
          :aria-label="t(call.handRaised ? 'call.lowerHand' : 'call.raiseHand')"
          @click="call.toggleHand"
        >
          <Hand :size="22" />
        </button>
        <button
          class="control"
          :aria-pressed="side === 'devices'"
          :aria-label="t('call.devices')"
          data-testid="call-devices"
          @click="toggleSide('devices')"
        >
          <Settings2 :size="22" />
        </button>
        <button
          class="control end"
          :aria-label="t(ringing ? 'common.cancel' : 'call.leave')"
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
  background: var(--call);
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
  width: 100%;
  padding: 0 16px;
  border-radius: 14px;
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
header .icon-btn {
  position: relative;
}
.icon-btn:hover:not(:disabled),
.icon-btn[aria-pressed='true'] {
  color: inherit;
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
  place-content: center;
  justify-items: center;
  gap: 18px;
}
.calling {
  font-size: 1.15em;
  color: #c3cbdd;
}
.quality.good {
  color: #4cc98a;
}
.quality.medium {
  color: #f2c14e;
}
.quality.low {
  color: #ff6b79;
}
.people {
  width: min(280px, 80vw);
  padding: 8px;
  overflow-y: auto;
  border-radius: 16px;
  background: var(--call-raised);
}
.people .option {
  display: grid;
  gap: 4px;
  padding: 6px 8px;
}
.people .field {
  width: 100%;
  color: #f1f4fb;
  border-color: rgb(255 255 255 / 25%);
  background: var(--call);
}
.count {
  position: absolute;
  top: 3px;
  inset-inline-end: 2px;
  min-width: 18px;
  padding: 0 4px;
  border-radius: 9px;
  font-size: 11px;
  line-height: 18px;
  color: #0b0f18;
  background: #f1f4fb;
}
.notice {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 auto 8px;
  padding: 7px 16px;
  border-radius: 18px;
  color: #ffe3a3;
  background: var(--call-raised);
}
@media (prefers-reduced-motion: no-preference) {
  :root:not([data-motion='reduced']) .spin {
    animation: spin 1s linear infinite;
  }
}
@keyframes spin {
  to {
    transform: rotate(1turn);
  }
}
.person {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 46px;
  padding: 0 8px;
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
  background: color-mix(in srgb, #fff 16%, var(--call));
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
@media (max-width: 767px) {
  header {
    gap: 0;
  }
  header .grow {
    margin-inline-start: 10px;
  }
  .wide {
    display: none;
  }
  footer {
    gap: 10px;
  }
  .control {
    width: 50px;
    height: 50px;
  }
}
@media (max-width: 767px) and (orientation: portrait) {
  .stage.sharing {
    flex-direction: column;
  }
  .people {
    position: absolute;
    z-index: 2;
    inset-block: 0;
    inset-inline-end: 12px;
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
