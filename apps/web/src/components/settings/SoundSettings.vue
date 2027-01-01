<script setup lang="ts">
import { Play, Square } from '@lucide/vue'
import { onBeforeUnmount, ref } from 'vue'
import { t } from '../../i18n'
import { services } from '../../lib/services'
import {
  defaultSounds,
  PROFILES,
  type SoundName,
  SOUNDS,
  volumeOf,
  type VolumeName,
  VOLUMES,
} from '../../lib/sounds'
import { useSettings } from '../../stores/settings'
import { useSounds } from '../../stores/sounds'

const { features } = services().config
const settings = useSettings()
const sounds = useSounds()
const canVibrate = 'vibrate' in navigator
/** What the volume of a group sounds like. */
const EXAMPLE: Record<VolumeName, SoundName> = {
  ringtone: 'ringtone',
  messages: 'message',
  calls: 'connected',
}

const playing = ref<SoundName | ''>('')
let timer: ReturnType<typeof setTimeout> | undefined
function preview(name: SoundName) {
  clearTimeout(timer)
  if (playing.value === name) {
    stop()
    return
  }
  sounds.preview(name)
  playing.value = name
  timer = setTimeout(() => (playing.value = ''), name === 'ringtone' ? 3900 : 1200)
}
function stop() {
  clearTimeout(timer)
  playing.value = ''
  sounds.stopPreview()
}
onBeforeUnmount(stop)

function setProfile(name: (typeof PROFILES)[number]) {
  stop()
  settings.values.sounds.profile = name
  if (name !== 'silent') preview('ringtone')
}
const isOn = (name: SoundName) => !settings.values.sounds.off.includes(name)
function setSound(name: SoundName, event: Event) {
  const off = settings.values.sounds.off.filter((item) => item !== name)
  settings.values.sounds.off = (event.target as HTMLInputElement).checked ? off : [...off, name]
}
function reset() {
  stop()
  settings.values.sounds = structuredClone(defaultSounds)
}
</script>

<template>
  <p v-if="!features.sounds" class="muted">{{ t('settings.sounds.disabled') }}</p>
  <template v-else>
    <label class="option"
      ><span
        >{{ t('settings.mute') }}<br /><span class="small muted">{{ t('settings.mute.hint') }}</span></span
      ><input v-model="settings.values.sounds.muted" type="checkbox" data-testid="sounds-muted"
    /></label>

    <fieldset :disabled="settings.values.sounds.muted">
      <legend>{{ t('settings.profile') }}</legend>
      <div class="profiles">
        <label v-for="name in PROFILES" :key="name">
          <input
            type="radio"
            name="profile"
            :checked="settings.values.sounds.profile === name"
            :data-testid="`profile-${name}`"
            @change="setProfile(name)"
          />
          <span class="card">
            <strong>{{ t(`settings.profile.${name}`) }}</strong>
            <span class="small muted">{{ t(`settings.profile.${name}.hint`) }}</span>
          </span>
        </label>
      </div>
    </fieldset>

    <template v-if="settings.values.sounds.profile !== 'silent'">
      <label v-for="name in VOLUMES" :key="name" class="option"
        ><span>{{ t(`settings.volume.${name}`) }}</span
        ><input
          v-model.number="settings.values.sounds.volumes[name]"
          type="range"
          min="0"
          max="1"
          step="0.05"
          :disabled="settings.values.sounds.muted"
          :aria-valuetext="`${Math.round(settings.values.sounds.volumes[name] * 100)} %`"
          :data-testid="`volume-${name}`"
          @change="playing !== EXAMPLE[name] && preview(EXAMPLE[name])"
      /></label>

      <div v-for="name in SOUNDS" :key="name" class="option">
        <label class="grow" :for="`sound-${name}`">{{ t(`settings.sound.${name}`) }}</label>
        <button
          class="icon-btn"
          :aria-label="t('settings.sound.play', { name: t(`settings.sound.${name}`) })"
          :aria-pressed="playing === name"
          :data-testid="`play-${name}`"
          :data-volume="volumeOf(name)"
          @click="preview(name)"
        >
          <component :is="playing === name ? Square : Play" :size="18" />
        </button>
        <input
          :id="`sound-${name}`"
          type="checkbox"
          :checked="isOn(name)"
          :disabled="settings.values.sounds.muted"
          @change="setSound(name, $event)"
        />
      </div>
    </template>
    <label v-if="canVibrate" class="option"
      ><span>{{ t('settings.vibrate') }}</span
      ><input v-model="settings.values.sounds.vibrate" type="checkbox"
    /></label>
    <p class="small muted">{{ t('settings.sounds.hint') }}</p>
    <button class="btn" data-testid="reset-sounds" @click="reset">{{ t('settings.sounds.reset') }}</button>
  </template>
</template>

<style scoped>
fieldset {
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}
fieldset:disabled {
  opacity: 0.55;
}
legend {
  margin-bottom: 10px;
  padding: 0;
  font-weight: 600;
}
.profiles {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(200px, 100%), 1fr));
  gap: 10px;
}
.profiles label {
  position: relative;
}
.profiles input {
  position: absolute;
  inset: 0;
  margin: 0;
  opacity: 0;
  cursor: pointer;
}
.card {
  display: grid;
  gap: 2px;
  height: 100%;
  padding: 12px 14px;
  border: 2px solid var(--line);
  border-radius: 14px;
  background: var(--surface-2);
}
input:checked + .card {
  border-color: var(--accent);
}
input:focus-visible + .card {
  outline: 2px solid var(--link);
  outline-offset: 2px;
}
</style>
