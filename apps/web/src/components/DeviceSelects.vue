<script setup lang="ts">
import { onBeforeUnmount, onMounted, shallowRef } from 'vue'
import { t } from '../i18n'
import { useCall } from '../stores/call'
import { useSettings } from '../stores/settings'

/** For the settings and for a running call, which changes over at once. */
const settings = useSettings()
const call = useCall()
const devices = shallowRef<MediaDeviceInfo[]>([])
const canSelectOutput = 'setSinkId' in HTMLMediaElement.prototype
const ofKind = (kind: MediaDeviceKind) =>
  devices.value.filter((device) => device.kind === kind && device.deviceId)
const load = async () => {
  devices.value = (await navigator.mediaDevices?.enumerateDevices().catch(() => [])) ?? []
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
onMounted(() => {
  void load()
  navigator.mediaDevices?.addEventListener('devicechange', load)
})
onBeforeUnmount(() => navigator.mediaDevices?.removeEventListener('devicechange', load))
defineExpose({ load })
</script>

<template>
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
    <select v-model="settings.values.outputDeviceId" class="field" data-testid="speaker">
      <option value="">{{ t('settings.defaultDevice') }}</option>
      <option v-for="device in ofKind('audiooutput')" :key="device.deviceId" :value="device.deviceId">
        {{ device.label || device.deviceId.slice(0, 8) }}
      </option>
    </select>
  </label>
</template>
