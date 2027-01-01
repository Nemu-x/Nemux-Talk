<script setup lang="ts">
import { captureTrack, iceServers } from '@nemux/call-engine'
import { onBeforeUnmount, ref, shallowRef, useTemplateRef } from 'vue'
import { t } from '../../i18n'
import { errorText } from '../../lib/errors'
import { services } from '../../lib/services'
import { useCall } from '../../stores/call'
import { useSettings } from '../../stores/settings'
import { useUi } from '../../stores/ui'
import DeviceSelects from '../DeviceSelects.vue'

const { api } = services()
const settings = useSettings()
const call = useCall()
const ui = useUi()

async function attempt(action: () => Promise<unknown>) {
  try {
    await action()
  } catch (error) {
    ui.toast(errorText(error), 'error')
  }
}

// --- devices
const selects = useTemplateRef<InstanceType<typeof DeviceSelects>>('selects')
const canSelectOutput = 'setSinkId' in HTMLMediaElement.prototype
const preview = useTemplateRef<HTMLVideoElement>('preview')
const testing = shallowRef<MediaStreamTrack[]>([])
const level = ref(0)
let meter: AudioContext | null = null
let frame = 0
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
  await selects.value?.load()
}
function stopTest() {
  cancelAnimationFrame(frame)
  void meter?.close()
  meter = null
  testing.value.forEach((track) => track.stop())
  testing.value = []
  level.value = 0
}
/** A tone from the chosen speaker, which the sounds of the system do not use. */
async function testSpeaker() {
  const context = new AudioContext()
  const [tone, volume, target] = [
    context.createOscillator(),
    context.createGain(),
    context.createMediaStreamDestination(),
  ]
  volume.gain.value = 0.25 * settings.values.sounds.volumes.calls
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

onBeforeUnmount(stopTest)
const yesNo = (value: boolean) => t(value ? 'common.yes' : 'common.no')
</script>

<template>
  <label class="option"
    ><span>{{ t('settings.startMuted') }}</span
    ><input v-model="settings.values.startMuted" type="checkbox"
  /></label>
  <label class="option"
    ><span>{{ t('settings.startWithCamera') }}</span
    ><input v-model="settings.values.startWithCamera" type="checkbox"
  /></label>
  <DeviceSelects ref="selects" />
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
</template>

<style scoped>
video {
  width: min(360px, 100%);
  border-radius: 14px;
  background: #000;
}
meter {
  width: min(360px, 100%);
}
</style>
