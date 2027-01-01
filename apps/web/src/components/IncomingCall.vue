<script setup lang="ts">
import { Phone, PhoneOff } from '@lucide/vue'
import type { Room } from '@nemux/shared'
import { onBeforeUnmount, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { t } from '../i18n'
import { services } from '../lib/services'
import { useCall } from '../stores/call'
import AvatarImage from './AvatarImage.vue'

const props = defineProps<{ room: Room }>()
const call = useCall()
const router = useRouter()

/** A quiet two-tone ring made in the browser; blocked without prior interaction. */
let context: AudioContext | null = null
let timer: ReturnType<typeof setInterval> | undefined
const giveUp = setTimeout(() => call.decline(), 45_000)
function ring() {
  if (!context || context.state !== 'running') return
  const start = context.currentTime
  ;[523, 659].forEach((frequency, i) => {
    const oscillator = context!.createOscillator()
    const gain = context!.createGain()
    oscillator.frequency.value = frequency
    gain.gain.setValueAtTime(0.0001, start + i * 0.35)
    gain.gain.exponentialRampToValueAtTime(0.12, start + i * 0.35 + 0.04)
    gain.gain.exponentialRampToValueAtTime(0.0001, start + i * 0.35 + 0.33)
    oscillator.connect(gain).connect(context!.destination)
    oscillator.start(start + i * 0.35)
    oscillator.stop(start + i * 0.35 + 0.34)
  })
}
onMounted(() => {
  if (services().capabilities.config('call', 'play-sounds', true)) {
    context = new AudioContext()
    ring()
    timer = setInterval(ring, 2000)
  }
})
onBeforeUnmount(() => {
  clearInterval(timer)
  clearTimeout(giveUp)
  void context?.close()
})

function accept() {
  const { token } = props.room
  const consent = services().capabilities.config<number>('call', 'recording-consent', 0)
  void router.push({ name: 'chat', params: { token } })
  // The conversation itself asks for the consent when it is required.
  if (consent === 1 || (consent === 2 && props.room.recordingConsent === 1)) call.decline()
  else void call.join(token, { video: false })
}
</script>

<template>
  <div class="incoming" role="alertdialog" :aria-label="t('call.incoming')" data-testid="incoming-call">
    <AvatarImage :room="room" :size="52" />
    <div class="grow">
      <strong class="ellipsis block">{{ room.displayName }}</strong>
      <span class="muted">{{ t('call.incoming') }}</span>
    </div>
    <button class="answer no" :aria-label="t('call.decline')" @click="call.decline">
      <PhoneOff :size="22" />
    </button>
    <button class="answer yes" :aria-label="t('call.accept')" data-testid="accept-call" @click="accept">
      <Phone :size="22" />
    </button>
  </div>
</template>

<style scoped>
.incoming {
  position: fixed;
  z-index: 60;
  top: calc(env(safe-area-inset-top) + 12px);
  inset-inline: 12px;
  display: flex;
  align-items: center;
  gap: 12px;
  max-width: 440px;
  margin-inline: auto;
  padding: 14px;
  border: 1px solid var(--line);
  border-radius: 20px;
  background: var(--surface);
  box-shadow: 0 14px 44px rgb(0 0 0 / 35%);
}
.block {
  display: block;
}
.answer {
  display: grid;
  place-items: center;
  width: 50px;
  height: 50px;
  border-radius: 50%;
  color: #fff;
}
.no {
  background: #c62839;
}
.yes {
  background: #17804a;
}
</style>
