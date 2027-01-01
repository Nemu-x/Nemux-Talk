<script setup lang="ts">
import { BellOff, Phone, PhoneOff, Video } from '@lucide/vue'
import type { Room } from '@nemux/shared'
import { computed, onBeforeUnmount, onMounted, useTemplateRef } from 'vue'
import { useRouter } from 'vue-router'
import { t } from '../i18n'
import { services } from '../lib/services'
import { isGroup } from '../lib/urls'
import { useCall } from '../stores/call'
import { useSettings } from '../stores/settings'
import AvatarImage from './AvatarImage.vue'

const props = defineProps<{ room: Room }>()
const call = useCall()
const router = useRouter()
const { capabilities, config } = services()
const video = computed(() => call.isVideo(props.room) && config.features.videoCalls)
const dialog = useTemplateRef<HTMLElement>('dialog')
const before = document.activeElement

function accept(withVideo: boolean) {
  const { token } = props.room
  const consent = capabilities.config<number>('call', 'recording-consent', 0)
  void router.push({ name: 'chat', params: { token } })
  // The conversation itself asks for the consent when it is required.
  if (consent === 1 || (consent === 2 && props.room.recordingConsent === 1)) call.decline()
  else
    void call.join(token, {
      video: withVideo || (useSettings().values.startWithCamera && config.features.videoCalls),
    })
}

/** The focus stays inside, so that the keyboard reaches nothing behind the call. */
function keep(event: KeyboardEvent) {
  const buttons = [...(dialog.value?.querySelectorAll('button') ?? [])]
  const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
  const next = (index + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length
  buttons[next]?.focus()
}
onMounted(() => dialog.value?.focus())
onBeforeUnmount(() => {
  if (before instanceof HTMLElement && before.isConnected) before.focus()
})
</script>

<template>
  <div class="backdrop">
    <div
      ref="dialog"
      class="incoming"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="incoming-name"
      aria-describedby="incoming-kind"
      tabindex="-1"
      data-testid="incoming-call"
      @keydown.tab.prevent="keep"
      @keydown.esc="call.silence"
    >
      <p id="incoming-kind" class="kind">
        <component :is="video ? Video : Phone" :size="17" aria-hidden="true" />
        {{ t(video ? 'call.incomingVideo' : 'call.incoming') }}
      </p>
      <div class="who">
        <span class="pulse"><AvatarImage :room="room" :size="128" /></span>
        <h2 id="incoming-name">{{ room.displayName }}</h2>
        <p v-if="isGroup(room)" class="muted">{{ t('call.inGroup') }}</p>
      </div>
      <button v-if="!call.silenced" class="silence" data-testid="silence-call" @click="call.silence">
        <BellOff :size="18" /> {{ t('call.silence') }}
      </button>
      <div class="answers">
        <button class="answer no" data-testid="decline-call" @click="call.decline">
          <span><PhoneOff :size="28" /></span>{{ t('call.decline') }}
        </button>
        <button v-if="video" class="answer yes" data-testid="accept-video" @click="accept(true)">
          <span><Video :size="28" /></span>{{ t('call.acceptVideo') }}
        </button>
        <button class="answer yes" data-testid="accept-call" @click="accept(false)">
          <span><Phone :size="28" /></span>{{ t(video ? 'call.acceptAudio' : 'call.accept') }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.backdrop {
  position: fixed;
  z-index: 60;
  inset: 0;
  display: grid;
  place-items: center;
  background: rgb(6 9 16 / 62%);
}
.incoming {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
  gap: 26px;
  width: min(420px, calc(100% - 32px));
  padding: 30px 26px;
  border: 1px solid var(--line);
  border-radius: 28px;
  outline: none;
  background: var(--surface);
  box-shadow: 0 24px 70px rgb(0 0 0 / 45%);
  text-align: center;
}
.kind {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--muted);
}
.who {
  display: grid;
  justify-items: center;
  gap: 14px;
  max-width: 100%;
}
.who h2 {
  overflow: hidden;
  max-width: 100%;
  font-size: 1.6em;
  overflow-wrap: anywhere;
}
.pulse {
  border-radius: 50%;
  box-shadow: 0 0 0 0 color-mix(in srgb, var(--accent) 55%, transparent);
}
.silence {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  padding: 0 18px;
  color: var(--muted);
}
.answers {
  display: flex;
  justify-content: space-evenly;
  width: 100%;
}
.answer {
  display: grid;
  justify-items: center;
  gap: 8px;
  min-width: 84px;
  padding: 6px;
}
.answer span {
  display: grid;
  place-items: center;
  width: 70px;
  height: 70px;
  border-radius: 50%;
  color: #fff;
}
.no span {
  background: #c62839;
}
.yes span {
  background: #17804a;
}
@media (prefers-reduced-motion: no-preference) {
  :root:not([data-motion='reduced']) .pulse {
    animation: pulse 1.6s ease-out infinite;
  }
}
@keyframes pulse {
  to {
    box-shadow: 0 0 0 34px transparent;
  }
}
@media (max-height: 560px) {
  .incoming {
    gap: 12px;
  }
  .who {
    grid-template-columns: auto 1fr;
    align-items: center;
  }
  .pulse {
    zoom: 0.6;
    grid-row: span 2;
  }
  .answer span {
    width: 56px;
    height: 56px;
  }
}
@media (max-width: 767px), (max-height: 560px) {
  .incoming {
    width: 100%;
    height: 100%;
    padding: calc(min(40px, 4vh) + env(safe-area-inset-top)) max(20px, env(safe-area-inset-right))
      calc(min(40px, 4vh) + env(safe-area-inset-bottom)) max(20px, env(safe-area-inset-left));
    overflow-y: auto;
    border: 0;
    border-radius: 0;
  }
}
</style>
