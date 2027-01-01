<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { t } from '../../i18n'
import { errorText } from '../../lib/errors'
import { openOutside, outsideLinks } from '../../lib/outside'
import { services } from '../../lib/services'
import { useCall } from '../../stores/call'
import { usePush } from '../../stores/push'
import { useSettings } from '../../stores/settings'
import { useSounds } from '../../stores/sounds'
import { useUi } from '../../stores/ui'
import AvatarImage from '../AvatarImage.vue'

const { capabilities, http, session, user } = services()
const settings = useSettings()
const push = usePush()
const call = useCall()
const ui = useUi()
const sounds = useSounds()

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

onMounted(() =>
  http
    .ocs<{ status?: string }>('GET', STATUS)
    .then(({ data }) => (status.value = data.status ?? ''))
    .catch(() => undefined),
)
const isOn = (event: Event) => (event.target as HTMLInputElement).checked
</script>

<template>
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
  <button class="btn danger" data-testid="logout" @click="logout">{{ t('settings.logout') }}</button>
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
  <h3>{{ t('settings.privacy') }}</h3>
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
</template>
