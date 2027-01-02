<script setup lang="ts">
import { X } from '@lucide/vue'
import { type AppConfig, Session } from '@nemux/auth'
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import { RouterView, useRoute, useRouter } from 'vue-router'
import AppNav from './components/AppNav.vue'
import AskDialog from './components/AskDialog.vue'
import CallConsent from './components/CallConsent.vue'
import CallEnded from './components/CallEnded.vue'
import CallScreen from './components/CallScreen.vue'
import IncomingCall from './components/IncomingCall.vue'
import NewConversation from './components/NewConversation.vue'
import PushOffer from './components/PushOffer.vue'
import { t } from './i18n'
import { errorText } from './lib/errors'
import { connect, loadConfig } from './lib/services'
import { HEX } from './lib/theme'
import { useCall } from './stores/call'
import { useChat } from './stores/chat'
import { useCreate } from './stores/create'
import { usePush } from './stores/push'
import { useRealtime } from './stores/realtime'
import { useRooms } from './stores/rooms'
import { useSettings } from './stores/settings'
import { useSounds } from './stores/sounds'
import { useUi } from './stores/ui'

const ui = useUi()
const settings = useSettings()
const rooms = useRooms()
const call = useCall()
const chat = useChat()
const create = useCreate()
const push = usePush()
const phase = ref<'loading' | 'ready' | 'no-talk' | 'error'>('loading')
const failure = shallowRef<unknown>(null)
let config: AppConfig | null = null

const login = () => {
  if (config) location.assign(new Session(config).loginUrl(location.pathname + location.search))
  else location.reload()
}

onMounted(async () => {
  try {
    config = await loadConfig()
    settings.brandColor = config.branding.primaryColor
    settings.brandTheme = config.branding.theme
    settings.brandAccents = config.branding.accents
    settings.nextcloudColor = config.nextcloudColor
    settings.enforced = !config.features.userThemes
    const services = await connect(config, () => (ui.sessionExpired = true))
    settings.nextcloudColor ||= safeColor(services.capabilities.raw.theming?.color)
    if (!services.capabilities.raw.talk) {
      phase.value = 'no-talk'
      return
    }
    rooms.start()
    useRealtime().start()
    call.watchIncoming()
    call.leaveWithPage()
    useSounds().start()
    phase.value = 'ready'
    await push.start()
  } catch (error) {
    if (ui.sessionExpired) login()
    failure.value = error
    phase.value = 'error'
  }
})

function safeColor(color: string | undefined): string {
  return color && HEX.test(color) ? color : ''
}

const title = computed(() => {
  const name = config?.branding.name ?? 'Nemux Talk'
  return rooms.unreadTotal ? `(${rooms.unreadTotal}) ${name}` : name
})
watch(title, (value) => (document.title = value))
watch(
  () => rooms.unreadTotal,
  (count) => {
    const badge = navigator as Navigator & {
      setAppBadge?: (count: number) => Promise<void>
      clearAppBadge?: () => Promise<void>
    }
    void (count ? badge.setAppBadge?.(count) : badge.clearAppBadge?.())?.catch(() => undefined)
  },
)

// Opening a conversation, or coming back to it, removes its notifications.
const route = useRoute()
const readNow = () => {
  if (route.name === 'chat' && document.hasFocus()) void push.clear(String(route.params.token))
}
watch(() => route.fullPath, readNow)
onMounted(() => window.addEventListener('focus', readNow))

// The address of a notification about a call. It can be old, so it only asks what is true now.
const router = useRouter()
watch(
  () => [phase.value, route.query.call] as const,
  ([state, asked]) => {
    if (state !== 'ready' || !asked || route.name !== 'chat') return
    const token = String(route.params.token)
    void router.replace({ name: 'chat', params: { token } })
    void call.openFromNotification(token)
  },
)

const canUpdate = computed(() => ui.updateReady && !call.active && !chat.busy)
function update() {
  navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true })
  push.registration?.waiting?.postMessage({ type: 'skip-waiting' })
}
</script>

<template>
  <div v-if="phase === 'ready'" class="shell" :class="{ 'in-call': call.active && call.minimized }">
    <AppNav />
    <main><RouterView /></main>
    <CallScreen v-if="call.active" />
    <CallEnded v-if="call.finished && !call.active" :call="call.finished" />
    <PushOffer v-if="push.offer && route.name !== 'chat' && route.name !== 'settings' && !call.active" />
    <NewConversation v-if="create.step" />
    <AskDialog />
    <CallConsent v-if="call.asking" />
    <IncomingCall v-if="call.incoming" :room="call.incoming" />
  </div>
  <div v-else class="splash">
    <p v-if="phase === 'loading'" role="status">{{ t('common.loading') }}</p>
    <template v-else>
      <h1>{{ phase === 'no-talk' ? t('error.noTalk') : t('error.start') }}</h1>
      <p v-if="failure" class="muted">{{ errorText(failure) }}</p>
      <button class="btn primary" @click="login">{{ t('error.signIn') }}</button>
    </template>
  </div>

  <div class="toasts" role="status" aria-live="polite">
    <div v-if="ui.sessionExpired && phase === 'ready'" class="toast error">
      {{ t('error.session') }} <button class="btn" @click="login">{{ t('error.signIn') }}</button>
    </div>
    <div v-if="canUpdate" class="toast">
      {{ t('update.available') }} <button class="btn primary" @click="update">{{ t('update.apply') }}</button>
    </div>
    <div
      v-for="toast in ui.toasts"
      :key="toast.id"
      class="toast"
      :class="toast.kind"
      @click="ui.dismiss(toast.id)"
    >
      <span class="grow">{{ toast.text }}</span>
      <button v-if="toast.action" class="btn" data-testid="toast-action" @click="toast.action.run()">
        {{ toast.action.label }}
      </button>
      <button v-if="toast.action" class="icon-btn" :aria-label="t('common.close')"><X :size="17" /></button>
    </div>
  </div>
</template>

<style scoped>
.shell {
  display: flex;
  height: 100%;
}
/* The bar of a running call gets its own place, so that it covers nothing. */
.in-call {
  padding-top: 52px;
}
main {
  flex: 1;
  min-width: 0;
  min-height: 0;
}
.splash {
  height: 100%;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 16px;
  padding: 24px;
  text-align: center;
}
.toasts {
  position: fixed;
  z-index: 100;
  inset-inline: 0;
  top: calc(env(safe-area-inset-top) + 12px);
  display: grid;
  justify-items: center;
  gap: 8px;
  padding: 0 12px;
  pointer-events: none;
}
.toast {
  display: flex;
  align-items: center;
  gap: 12px;
  max-width: 560px;
  padding: 10px 16px;
  pointer-events: auto;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 12px;
  box-shadow: var(--shadow);
}
.toast.error {
  border-color: var(--danger);
}
@media (max-width: 767px) {
  .shell {
    flex-direction: column-reverse;
  }
}
</style>
