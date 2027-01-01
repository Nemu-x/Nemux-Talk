<script setup lang="ts">
import { Circle, CircleCheck, Play } from '@lucide/vue'
import { captureTrack, iceServers } from '@nemux/call-engine'
import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef, useTemplateRef } from 'vue'
import { useRouter } from 'vue-router'
import AvatarImage from '../components/AvatarImage.vue'
import { formatDateTime, languages, t } from '../i18n'
import { type Report, report } from '../lib/diagnostics'
import { errorText } from '../lib/errors'
import { openOutside, outsideLinks } from '../lib/outside'
import { services } from '../lib/services'
import { useCall } from '../stores/call'
import { usePush } from '../stores/push'
import { RINGTONES, type SoundName, SOUNDS } from '../lib/sounds'
import { useSettings } from '../stores/settings'
import { useSounds } from '../stores/sounds'
import { useUi } from '../stores/ui'

const { api, capabilities, config, http, session, user } = services()
const settings = useSettings()
const push = usePush()
const call = useCall()
const ui = useUi()
const sounds = useSounds()
const router = useRouter()
const version = __APP_VERSION__
const build = __BUILD_COMMIT__
const source = 'https://github.com/Nemu-x/Nemux-Talk'
const sections = ['account', 'appearance', 'notifications', 'sounds', 'calls', 'privacy', 'diagnostics', 'about'] as const // prettier-ignore
const languageName = (code: string) => new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? code

async function attempt(action: () => Promise<unknown>) {
  try {
    await action()
  } catch (error) {
    ui.toast(errorText(error), 'error')
  }
}

// --- account
const server = location.host + session.url('')
const status = ref('')
const STATUS = '/apps/user_status/api/v1/user_status'
const setStatus = (statusType: string) =>
  attempt(async () => {
    await http.ocs('PUT', `${STATUS}/status`, { body: { statusType } })
    status.value = statusType
    sounds.statusChanged(statusType)
  })
async function logout() {
  await call.leave()
  await push.wipe()
  await session.refreshToken().catch(() => undefined)
  location.assign(session.logoutUrl())
}

// --- privacy, stored by Talk for all clients (0 = public, 1 = private)
const privacy = reactive({
  read_status_privacy: capabilities.config('chat', 'read-privacy', 0),
  typing_privacy: capabilities.config('chat', 'typing-privacy', 0),
})
const setPrivacy = (key: keyof typeof privacy, on: boolean) =>
  attempt(async () => {
    const value = on ? 0 : 1
    await http.ocs('POST', '/apps/spreed/api/v1/settings/user', { body: { key, value } })
    privacy[key] = value
    const chat = capabilities.raw.talk?.config.chat
    if (chat) chat[key === 'typing_privacy' ? 'typing-privacy' : 'read-privacy'] = value
  })
async function clearData() {
  await push.wipe()
  settings.reset()
  ui.toast(t('settings.cleared'))
}

// --- devices
const devices = shallowRef<MediaDeviceInfo[]>([])
const ofKind = (kind: MediaDeviceKind) =>
  devices.value.filter((device) => device.kind === kind && device.deviceId)
const canVibrate = 'vibrate' in navigator
const canSelectOutput = 'setSinkId' in HTMLMediaElement.prototype
const preview = useTemplateRef<HTMLVideoElement>('preview')
const testing = shallowRef<MediaStreamTrack[]>([])
const level = ref(0)
let meter: AudioContext | null = null
let frame = 0
const loadDevices = async () => {
  devices.value = (await navigator.mediaDevices?.enumerateDevices().catch(() => [])) ?? []
}
async function startTest() {
  const results = await Promise.allSettled([
    captureTrack('audio', settings.values.devices),
    captureTrack('video', settings.values.devices),
  ])
  const tracks = results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []))
  for (const result of results) {
    if (result.status === 'rejected') {
      const { problem, kind } = result.reason as { problem: string; kind: string }
      ui.toast(t(`call.media.${problem}`, { device: t(`call.device.${kind}`) }), 'error')
    }
  }
  testing.value = tracks
  const audio = tracks.find((track) => track.kind === 'audio')
  if (preview.value)
    preview.value.srcObject = new MediaStream(tracks.filter((track) => track.kind === 'video'))
  if (audio) {
    meter = new AudioContext()
    const analyser = meter.createAnalyser()
    meter.createMediaStreamSource(new MediaStream([audio])).connect(analyser)
    const data = new Uint8Array(analyser.fftSize)
    const draw = () => {
      analyser.getByteTimeDomainData(data)
      level.value = Math.max(...data.map((value) => Math.abs(value - 128))) / 128
      frame = requestAnimationFrame(draw)
    }
    draw()
  }
  await loadDevices()
}
function stopTest() {
  cancelAnimationFrame(frame)
  void meter?.close()
  meter = null
  testing.value.forEach((track) => track.stop())
  testing.value = []
  level.value = 0
}
function setDevice(key: 'audioDeviceId' | 'videoDeviceId', event: Event) {
  const id = (event.target as HTMLSelectElement).value
  settings.values.devices = {
    ...settings.values.devices,
    [key]: id || undefined,
    ...(key === 'videoDeviceId' ? { facingMode: undefined } : {}),
  }
  if (call.active) void call.switchDevice(key === 'audioDeviceId' ? 'audio' : 'video')
}

// --- sounds
const soundOn = (name: SoundName) => !settings.values.sounds.off.includes(name)
function setSound(name: SoundName, on: boolean) {
  const off = settings.values.sounds.off.filter((item) => item !== name)
  settings.values.sounds.off = on ? off : [...off, name]
}
/** A tone from the chosen speaker, which the sounds of the system do not use. */
async function testSpeaker() {
  const context = new AudioContext()
  const [tone, volume, target] = [
    context.createOscillator(),
    context.createGain(),
    context.createMediaStreamDestination(),
  ]
  volume.gain.value = 0.25 * settings.values.sounds.volume
  tone.connect(volume).connect(target)
  const audio = new Audio()
  audio.srcObject = target.stream
  if (canSelectOutput && settings.values.outputDeviceId)
    await audio.setSinkId(settings.values.outputDeviceId).catch(() => undefined)
  tone.start()
  await audio.play().catch(() => undefined)
  setTimeout(() => {
    audio.srcObject = null
    void context.close()
  }, 900)
}

// --- diagnostics
const diagnostics = shallowRef<Report | null>(null)
const diagnosticsText = computed(() => JSON.stringify(diagnostics.value, null, 2))
const createReport = () => attempt(async () => (diagnostics.value = await report()))
const copyReport = () =>
  attempt(async () => {
    await navigator.clipboard.writeText(diagnosticsText.value)
    ui.toast(t('settings.diagnostics.copied'))
  })

// --- network test: gathers candidates with the servers that Talk would use
const network = ref<Record<string, boolean> | null>(null)
const networkBusy = ref(false)
const testNetwork = () =>
  attempt(async () => {
    networkBusy.value = true
    network.value = null
    const found: Record<string, boolean> = { host: false, srflx: false, relay: false }
    const pc = new RTCPeerConnection({ iceServers: iceServers(await api.signalingSettings()) })
    try {
      pc.createDataChannel('test')
      const gathered = new Promise<void>((resolve) => {
        setTimeout(resolve, 8000)
        pc.onicecandidate = ({ candidate }) => {
          if (!candidate) resolve()
          else if (candidate.type) found[candidate.type] = true
        }
      })
      await pc.setLocalDescription(await pc.createOffer())
      await gathered
      network.value = found
    } finally {
      pc.close()
      networkBusy.value = false
    }
  })

onMounted(() => {
  void push.refresh()
  void loadDevices()
  void http
    .ocs<{ status?: string }>('GET', STATUS)
    .then(({ data }) => (status.value = data.status ?? ''))
    .catch(() => undefined)
})
onBeforeUnmount(stopTest)
const when = (value: number | null) => (value ? formatDateTime(value) : t('settings.diag.never'))
const yesNo = (value: boolean) => t(value ? 'common.yes' : 'common.no')
/** Each step is known for itself. Permission alone does not mean that anything arrives. */
const pushSteps = computed(() => {
  const { registeredAt, activatedAt, testedAt } = push.diagnostics
  const date = (value: number | null) => (value ? formatDateTime(value) : '')
  return [
    { name: 'worker', done: push.worker === 'active', detail: t(`settings.worker.${push.worker}`) },
    {
      name: 'permission',
      done: push.permission === 'granted',
      detail: t(`settings.permission.${push.permission}`),
    },
    { name: 'created', done: push.subscribed, detail: '' },
    { name: 'registered', done: push.subscribed && registeredAt !== null, detail: date(registeredAt) },
    { name: 'activated', done: push.subscribed && activatedAt !== null, detail: date(activatedAt) },
    { name: 'tested', done: testedAt !== null, detail: date(testedAt) },
  ]
})
const isOn = (event: Event) => (event.target as HTMLInputElement).checked
</script>

<template>
  <div class="page">
    <h1>{{ t('nav.settings') }}</h1>
    <nav class="jump">
      <a
        v-for="name in sections"
        :key="name"
        :href="`#${name}`"
        @click.prevent="router.replace({ hash: `#${name}` })"
        >{{ t(`settings.${name}`) }}</a
      >
    </nav>

    <section id="account">
      <h2>{{ t('settings.account') }}</h2>
      <div class="row">
        <AvatarImage :user-id="user.id" :name="user.displayName" :size="60" />
        <div>
          <strong>{{ user.displayName }}</strong>
          <p class="muted small">{{ t('settings.server') }}: {{ server }}</p>
        </div>
      </div>
      <label v-if="status" class="option"
        ><span>{{ t('settings.status') }}</span>
        <select class="field" :value="status" @change="setStatus(($event.target as HTMLSelectElement).value)">
          <!-- Nextcloud reports it, but nobody can choose it. -->
          <option v-if="status === 'offline'" value="offline" disabled>
            {{ t('settings.status.offline') }}
          </option>
          <option v-for="name in ['online', 'away', 'busy', 'dnd', 'invisible']" :key="name" :value="name">
            {{ t(`settings.status.${name}`) }}
          </option>
        </select>
      </label>
      <div class="row">
        <button class="btn danger" data-testid="logout" @click="logout">{{ t('settings.logout') }}</button>
        <button class="btn" @click="logout">{{ t('settings.switchAccount') }}</button>
      </div>
      <p class="links">
        <a
          v-for="item in outsideLinks()"
          :key="item.name"
          :href="item.href"
          :data-testid="`open-${item.name}`"
          @click="openOutside($event, item.href)"
          >{{ t(`settings.open.${item.name}`) }}</a
        >
      </p>
    </section>

    <section id="appearance">
      <h2>{{ t('settings.appearance') }}</h2>
      <p v-if="settings.enforced" class="muted">{{ t('settings.theme.enforced') }}</p>
      <label v-if="!settings.enforced" class="option"
        ><span>{{ t('settings.theme') }}</span>
        <select v-model="settings.values.theme" class="field" data-testid="theme">
          <option v-for="name in ['default', 'system', 'light', 'dark', 'amoled']" :key="name" :value="name">
            {{ t(`settings.theme.${name}`) }}
          </option>
        </select>
      </label>
      <label v-if="!settings.enforced" class="option"
        ><span>{{ t('settings.accent') }}</span>
        <input
          type="color"
          :value="settings.values.accent || settings.brandColor"
          @input="settings.values.accent = ($event.target as HTMLInputElement).value"
        />
      </label>
      <label class="option"
        ><span>{{ t('settings.fontSize') }}</span
        ><input v-model.number="settings.values.fontSize" type="range" min="12" max="22"
      /></label>
      <label class="option"
        ><span>{{ t('settings.compact') }}</span
        ><input v-model="settings.values.compact" type="checkbox"
      /></label>
      <label class="option"
        ><span>{{ t('settings.motion') }}</span
        ><input v-model="settings.values.reducedMotion" type="checkbox"
      /></label>
      <label class="option"
        ><span>{{ t('settings.language') }}</span>
        <select v-model="settings.values.language" class="field" data-testid="language">
          <option value="auto">{{ t('settings.language.auto') }}</option>
          <option v-for="code in languages" :key="code" :value="code">{{ languageName(code) }}</option>
        </select>
      </label>
      <label class="option"
        ><span>{{ t('settings.hourCycle') }}</span>
        <select v-model="settings.values.hourCycle" class="field">
          <option v-for="name in ['auto', 'h23', 'h12']" :key="name" :value="name">
            {{ t(`settings.hourCycle.${name}`) }}
          </option>
        </select>
      </label>
    </section>

    <section id="notifications">
      <h2>{{ t('settings.notifications') }}</h2>
      <div class="option">
        <span
          >{{ t('settings.push') }}<br /><span
            class="small muted"
            data-testid="push-state"
            :data-state="push.state"
            >{{ t(`settings.push.state.${push.state}`) }}</span
          ></span
        >
        <button
          v-if="push.enabled"
          class="btn"
          :disabled="push.busy"
          data-testid="push-disable"
          @click="push.disable"
        >
          {{ t('settings.push.disable') }}
        </button>
        <button
          v-else-if="push.support === 'ok'"
          class="btn primary"
          :disabled="push.busy || push.permission === 'denied'"
          data-testid="push-enable"
          @click="push.enable"
        >
          {{ t('settings.push.enable') }}
        </button>
      </div>
      <p v-if="push.support !== 'ok'" class="muted">{{ t(`settings.push.support.${push.support}`) }}</p>
      <p v-else-if="push.permission === 'denied'" class="muted">{{ t('settings.push.denied') }}</p>

      <label v-for="key in ['preview', 'calls', 'sound', 'group'] as const" :key="key" class="option">
        <span>{{ t(`settings.push.${key}`) }}</span>
        <input
          type="checkbox"
          :checked="push.preferences[key]"
          :disabled="push.busy"
          :data-testid="`push-${key}`"
          @change="push.setPreference({ [key]: isOn($event) })"
        />
      </label>

      <h3>{{ t('settings.push.steps') }}</h3>
      <ol class="steps" data-testid="push-steps">
        <li
          v-for="step in pushSteps"
          :key="step.name"
          :class="{ done: step.done }"
          :data-step="step.name"
          :data-done="step.done"
        >
          <component :is="step.done ? CircleCheck : Circle" :size="18" aria-hidden="true" />
          <span>{{ t(`settings.step.${step.name}`) }}</span>
          <span class="muted small">{{ step.detail }}</span>
        </li>
      </ol>
      <p v-if="push.diagnostics.lastError" class="small error">
        {{ t('settings.diag.lastError') }}: {{ push.diagnostics.lastError }}
      </p>
      <p class="small muted">{{ t('settings.diag.lastPush') }}: {{ when(push.diagnostics.lastPushAt) }}</p>
      <div v-if="push.enabled" class="row">
        <button
          class="btn"
          :disabled="push.busy || push.state !== 'active'"
          data-testid="push-test"
          @click="push.test"
        >
          {{ t('settings.push.test') }}
        </button>
        <button class="btn" :disabled="push.busy" data-testid="push-repair" @click="push.repair">
          {{ t('settings.push.repair') }}
        </button>
        <button class="btn danger" :disabled="push.busy" data-testid="push-remove" @click="push.disable">
          {{ t('settings.push.remove') }}
        </button>
      </div>
      <p class="small muted">{{ t('settings.push.separate') }}</p>
    </section>

    <section id="sounds">
      <h2>{{ t('settings.sounds') }}</h2>
      <p v-if="!config.features.sounds" class="muted">{{ t('settings.sounds.disabled') }}</p>
      <template v-else>
        <label class="option"
          ><span>{{ t('settings.volume') }}</span
          ><input v-model.number="settings.values.sounds.volume" type="range" min="0" max="1" step="0.05"
        /></label>
        <label class="option"
          ><span>{{ t('settings.ringtone') }}</span>
          <select v-model="settings.values.sounds.ringtone" class="field" data-testid="ringtone">
            <option v-for="name in RINGTONES" :key="name" :value="name">
              {{ t(`settings.ringtone.${name}`) }}
            </option>
          </select>
        </label>
        <div v-for="name in SOUNDS" :key="name" class="option">
          <label class="grow" :for="`sound-${name}`">{{ t(`settings.sound.${name}`) }}</label>
          <button
            class="icon-btn"
            :aria-label="t('settings.sound.play', { name: t(`settings.sound.${name}`) })"
            :data-testid="`play-${name}`"
            @click="sounds.play(name, true)"
          >
            <Play :size="18" />
          </button>
          <input
            :id="`sound-${name}`"
            type="checkbox"
            :checked="soundOn(name)"
            @change="setSound(name, isOn($event))"
          />
        </div>
        <label v-if="canVibrate" class="option"
          ><span>{{ t('settings.vibrate') }}</span
          ><input v-model="settings.values.sounds.vibrate" type="checkbox"
        /></label>
        <p class="small muted">{{ t('settings.sounds.hint') }}</p>
      </template>
    </section>

    <section id="calls">
      <h2>{{ t('settings.calls') }}</h2>
      <label class="option"
        ><span>{{ t('settings.startMuted') }}</span
        ><input v-model="settings.values.startMuted" type="checkbox"
      /></label>
      <label class="option"
        ><span>{{ t('settings.startWithCamera') }}</span
        ><input v-model="settings.values.startWithCamera" type="checkbox"
      /></label>
      <label class="option"
        ><span>{{ t('settings.microphone') }}</span>
        <select
          class="field"
          data-testid="microphone"
          :value="settings.values.devices.audioDeviceId ?? ''"
          @change="setDevice('audioDeviceId', $event)"
        >
          <option value="">{{ t('settings.defaultDevice') }}</option>
          <option v-for="device in ofKind('audioinput')" :key="device.deviceId" :value="device.deviceId">
            {{ device.label || device.deviceId.slice(0, 8) }}
          </option>
        </select>
      </label>
      <label class="option"
        ><span>{{ t('settings.camera') }}</span>
        <select
          class="field"
          :value="settings.values.devices.videoDeviceId ?? ''"
          @change="setDevice('videoDeviceId', $event)"
        >
          <option value="">{{ t('settings.defaultDevice') }}</option>
          <option v-for="device in ofKind('videoinput')" :key="device.deviceId" :value="device.deviceId">
            {{ device.label || device.deviceId.slice(0, 8) }}
          </option>
        </select>
      </label>
      <label v-if="canSelectOutput && ofKind('audiooutput').length" class="option"
        ><span>{{ t('settings.output') }}</span>
        <select v-model="settings.values.outputDeviceId" class="field">
          <option value="">{{ t('settings.defaultDevice') }}</option>
          <option v-for="device in ofKind('audiooutput')" :key="device.deviceId" :value="device.deviceId">
            {{ device.label || device.deviceId.slice(0, 8) }}
          </option>
        </select>
      </label>
      <label class="option"
        ><span>{{ t('settings.quality') }}</span>
        <select v-model="settings.values.devices.videoQuality" class="field">
          <option v-for="name in ['low', 'medium', 'high']" :key="name" :value="name">
            {{ t(`settings.quality.${name}`) }}
          </option>
        </select>
      </label>
      <button class="btn" data-testid="test-speaker" @click="testSpeaker">
        {{ t('settings.testSpeaker') }}
      </button>
      <video v-show="testing.length" ref="preview" autoplay muted playsinline />
      <meter v-if="testing.length" :value="level" max="1" />
      <button class="btn" :disabled="call.active" @click="testing.length ? stopTest() : startTest()">
        {{ t(testing.length ? 'settings.stopTest' : 'settings.testDevices') }}
      </button>
      <div class="option">
        <span>{{ t('settings.network') }}</span><button
          class="btn"
          :disabled="networkBusy"
          @click="testNetwork"
        >
          {{ t('settings.network.run') }}
        </button>
      </div>
      <dl v-if="network">
        <template v-for="(ok, name) in network" :key="name"
          ><template v-if="name !== 'prflx'"
            ><dt>{{ t(`settings.network.${name}`) }}</dt>
            <dd>{{ yesNo(ok) }}</dd></template
          ></template
        >
      </dl>
    </section>

    <section id="privacy">
      <h2>{{ t('settings.privacy') }}</h2>
      <label class="option"
        ><span>{{ t('settings.readStatus') }}</span
        ><input
          type="checkbox"
          :checked="privacy.read_status_privacy === 0"
          @change="setPrivacy('read_status_privacy', isOn($event))"
      /></label>
      <label v-if="capabilities.has('typing-privacy')" class="option"
        ><span>{{ t('settings.typing') }}</span
        ><input
          type="checkbox"
          :checked="privacy.typing_privacy === 0"
          @change="setPrivacy('typing_privacy', isOn($event))"
      /></label>
      <p class="muted small">{{ t('settings.localData') }}</p>
      <button class="btn danger" @click="clearData">{{ t('settings.clear') }}</button>
    </section>

    <section id="diagnostics">
      <h2>{{ t('settings.diagnostics') }}</h2>
      <p class="small muted">{{ t('settings.diagnostics.hint') }}</p>
      <div class="row">
        <button class="btn" data-testid="create-report" @click="createReport">
          {{ t('settings.diagnostics.create') }}
        </button>
        <button v-if="diagnostics" class="btn" @click="copyReport">{{ t('action.copy') }}</button>
      </div>
      <pre v-if="diagnostics" class="small" data-testid="report">{{ diagnosticsText }}</pre>
    </section>

    <section id="about">
      <h2>{{ t('settings.about') }}</h2>
      <dl>
        <dt>{{ t('settings.version') }}</dt>
        <dd>{{ version }}</dd>
        <dt>{{ t('settings.build') }}</dt>
        <dd>{{ build }}</dd>
        <dt>Nextcloud</dt>
        <dd>{{ capabilities.raw.version }}</dd>
        <dt>{{ t('settings.talkVersion') }}</dt>
        <dd>{{ capabilities.raw.talk?.version ?? '–' }}</dd>
      </dl>
      <p class="links">
        <a :href="source" target="_blank" rel="noopener noreferrer">{{ t('settings.source') }}</a>
        <a :href="`${source}/blob/main/LICENSE`" target="_blank" rel="noopener noreferrer"
          >{{ t('settings.license') }}: AGPL-3.0-or-later</a
        >
        <a :href="`${source}/blob/main/THIRD_PARTY_NOTICES.md`" target="_blank" rel="noopener noreferrer">{{
          t('settings.notices')
        }}</a>
        <a
          v-if="config.branding.supportUrl"
          :href="config.branding.supportUrl"
          target="_blank"
          rel="noopener noreferrer"
          >{{ t('settings.support') }}</a
        >
        <a
          v-if="config.branding.privacyUrl"
          :href="config.branding.privacyUrl"
          target="_blank"
          rel="noopener noreferrer"
          >{{ t('settings.privacyPolicy') }}</a
        >
        <a
          v-if="config.branding.legalUrl"
          :href="config.branding.legalUrl"
          target="_blank"
          rel="noopener noreferrer"
          >{{ t('settings.legal') }}</a
        >
      </p>
      <p v-if="config.branding.footer" class="small">{{ config.branding.footer }}</p>
      <p class="small muted">{{ t('settings.independent') }}</p>
    </section>
  </div>
</template>

<style scoped>
.steps {
  display: grid;
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.steps li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
  color: var(--muted);
}
.steps .done {
  color: inherit;
}
.steps .done svg {
  color: var(--accent);
}
.error {
  color: var(--danger);
}
h3 {
  margin: 8px 0 0;
  font-size: 1em;
}
.page {
  padding-top: calc(16px + env(safe-area-inset-top));
}
.jump,
.links {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 18px;
  margin-block: 10px;
}
.jump a,
.links a {
  display: inline-grid;
  place-items: center;
  min-height: 40px;
}
section {
  display: grid;
  gap: 12px;
  padding: 18px 0;
  border-top: 1px solid var(--line);
}
.option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  min-height: 44px;
}
.option .field {
  width: min(260px, 55%);
}
input[type='checkbox'] {
  width: 22px;
  height: 22px;
  accent-color: var(--accent);
}
input[type='range'] {
  accent-color: var(--accent);
}
.btn {
  justify-self: start;
}
dl {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 6px 18px;
  margin: 8px 0;
}
dt {
  color: var(--muted);
}
dd {
  margin: 0;
  overflow-wrap: anywhere;
}
summary {
  min-height: 40px;
  cursor: pointer;
}
video {
  width: min(360px, 100%);
  border-radius: 14px;
  background: #000;
}
pre {
  max-height: 420px;
  margin: 0;
  padding: 12px;
  overflow: auto;
  border-radius: var(--radius);
  background: var(--surface-2);
}
meter {
  width: min(360px, 100%);
}
</style>
