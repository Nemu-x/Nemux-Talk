<script setup lang="ts">
import { Copy, Eraser, Trash2 } from '@lucide/vue'
import { type Ban, Listable, Permission, type Room, RoomType } from '@nemux/shared'
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { formatDateTime, t } from '../i18n'
import { errorText } from '../lib/errors'
import { fromLocalInput, toLocalInput } from '../lib/time'
import { services } from '../lib/services'
import { isGroup } from '../lib/urls'
import { useChat } from '../stores/chat'
import { useRooms } from '../stores/rooms'
import { useUi } from '../stores/ui'
import PictureField from './PictureField.vue'
import SettingSwitch from './SettingSwitch.vue'

/** Everything that only moderators can change. The server checks every one of these again. */
const props = defineProps<{ room: Room }>()
const { api, capabilities, session } = services()
const rooms = useRooms()
const ui = useUi()
const chat = useChat()
const router = useRouter()
const busy = ref(false)

async function run(action: () => Promise<Room | void>): Promise<boolean> {
  if (busy.value) return false
  busy.value = true
  try {
    const room = await action()
    if (room) rooms.upsert(room)
    return true
  } catch (error) {
    ui.toast(errorText(error), 'error')
    return false
  } finally {
    busy.value = false
  }
}
const group = computed(() => isGroup(props.room))
/** The calendar owns the name of its conversations. */
const ownName = computed(() => group.value && props.room.objectType !== 'event')

// --- name, description, picture
const name = ref('')
const description = ref('')
const picture = shallowRef<Blob | null>(null)
const emoji = ref('')
const color = ref('2f6bff')
watch(
  () => props.room.token,
  () => {
    name.value = props.room.displayName
    description.value = props.room.description
    picture.value = null
    emoji.value = ''
  },
  { immediate: true },
)
const changed = computed(
  () =>
    (name.value.trim() !== '' && name.value.trim() !== props.room.displayName) ||
    description.value.trim() !== props.room.description ||
    picture.value !== null ||
    emoji.value !== '',
)
const save = () =>
  run(async () => {
    const { token } = props.room
    const keep = (room: Room) => rooms.upsert(room)
    if (ownName.value && name.value.trim() && name.value.trim() !== props.room.displayName)
      keep(await api.rename(token, name.value.trim()))
    if (description.value.trim() !== props.room.description)
      keep(await api.setDescription(token, description.value.trim()))
    if (picture.value) keep(await api.setAvatar(token, picture.value))
    else if (emoji.value) keep(await api.setAvatarEmoji(token, emoji.value, color.value))
    picture.value = null
    emoji.value = ''
    ui.toast(t('manage.saved'))
  })

// --- who can come in
const isPublic = computed(() => props.room.type === RoomType.Public)
const passwordNeeded = capabilities.config('conversations', 'force-passwords', false)
const password = ref('')
const asking = ref(false)
function link(on: boolean) {
  if (on && passwordNeeded) asking.value = true
  else void run(() => api.setPublic(props.room.token, on))
}
async function savePassword(value: string) {
  const done = await run(() =>
    isPublic.value ? api.setPassword(props.room.token, value) : api.setPublic(props.room.token, true, value),
  )
  if (!done) return
  password.value = ''
  asking.value = false
}
/** Guests have no account, so the link leads to the page of the official Talk. */
const address = computed(() => new URL(session.url(`/call/${props.room.token}`), location.origin).href)
const copy = () =>
  navigator.clipboard.writeText(address.value).then(
    () => ui.toast(t('manage.copied')),
    () => ui.toast(t('error.generic'), 'error'),
  )

// --- lobby
const until = ref('')
watch(
  () => props.room.lobbyTimer,
  (value) => (until.value = value ? toLocalInput(value) : ''),
  { immediate: true },
)
const setLobby = (on: boolean) =>
  run(() => api.setLobby(props.room.token, on, on ? fromLocalInput(until.value) : 0))

// --- permissions
const ALL =
  Permission.StartCall |
  Permission.JoinCall |
  Permission.PublishAudio |
  Permission.PublishVideo |
  Permission.PublishScreen |
  Permission.Chat |
  Permission.React
const RIGHTS = [
  ['chat', Permission.Chat],
  ...(capabilities.has('react-permission') ? [['react', Permission.React] as const] : []),
  ['start', Permission.StartCall],
  ['audio', Permission.PublishAudio],
  ['video', Permission.PublishVideo],
  ['screen', Permission.PublishScreen],
] as const
/** 0 stands for what the administrator has set for everybody. */
const rights = computed(() => props.room.defaultPermissions || capabilities.config('permissions', 'default', ALL))
function setRight(right: number, on: boolean) {
  const next = (on ? rights.value | right : rights.value & ~right) | Permission.Custom
  return run(() => api.setDefaultPermissions(props.room.token, next))
}

// --- expiry
const TIMES = [0, 3600, 28_800, 86_400, 604_800, 2_419_200]
const times = computed(() => [...new Set([...TIMES, props.room.messageExpiration])].sort((a, b) => a - b))
const timeName = (seconds: number) =>
  TIMES.includes(seconds)
    ? t(`manage.expire.${seconds}`)
    : t('manage.expire.hours', { count: Math.round(seconds / 3600) })

// --- banned people
const bans = shallowRef<Ban[]>([])
const loadBans = async () => {
  if (group.value && capabilities.has('ban-v1')) bans.value = await api.bans(props.room.token).catch(() => [])
}
onMounted(loadBans)
async function unban(id: number) {
  await run(() => api.unban(props.room.token, id))
  await loadBans()
}

// --- what cannot be taken back
async function clear() {
  const sure = await ui.ask({
    title: t('manage.clearTitle', { name: props.room.displayName }),
    text: t('manage.clearText'),
    confirm: t('manage.clear'),
    danger: true,
  })
  const { token } = props.room
  if (sure && (await run(() => api.clearHistory(token))) && chat.token === token) await chat.open(token)
}
async function destroy() {
  const sure = await ui.ask({
    title: t('manage.deleteTitle', { name: props.room.displayName }),
    text: t('manage.deleteText'),
    confirm: t('manage.delete'),
    danger: true,
  })
  const { token } = props.room
  if (!sure || !(await run(() => api.deleteConversation(token)))) return
  rooms.remove(token)
  void router.push({ name: 'chats' })
}
</script>

<template>
  <div class="manage">
    <form v-if="group" class="part" @submit.prevent="save">
      <div class="row identity">
        <PictureField v-model:picture="picture" v-model:emoji="emoji" v-model:color="color" />
        <input
          v-model="name"
          class="field grow"
          maxlength="255"
          :disabled="!ownName"
          :aria-label="t('contacts.groupName')"
          data-testid="manage-name"
        />
      </div>
      <textarea
        v-if="capabilities.has('room-description')"
        v-model="description"
        class="field"
        rows="3"
        :maxlength="capabilities.config('conversations', 'description-length', 500)"
        :placeholder="t('create.description')"
        :aria-label="t('create.description')"
        data-testid="manage-description"
      />
      <div class="row">
        <button class="btn primary" :disabled="busy || !changed" data-testid="manage-save">
          {{ t('manage.save') }}
        </button>
        <button
          v-if="room.isCustomAvatar"
          type="button"
          class="btn"
          :disabled="busy"
          @click="run(() => api.removeAvatar(room.token))"
        >
          {{ t('create.removePicture') }}
        </button>
      </div>
    </form>

    <section v-if="group" class="part">
      <h3>{{ t('access.title') }}</h3>
      <SettingSwitch
        :label="t('manage.link')"
        :hint="t('manage.linkHint')"
        :on="isPublic"
        :disabled="busy"
        data-testid="manage-link"
        @set="link"
      />
      <div v-if="isPublic" class="row address">
        <code class="grow ellipsis" data-testid="conversation-link">{{ address }}</code>
        <button class="btn" @click="copy"><Copy :size="17" /> {{ t('manage.copy') }}</button>
      </div>
      <form
        v-if="isPublic || asking"
        class="row address"
        @submit.prevent="savePassword(password)"
      >
        <input
          v-model="password"
          class="field grow"
          type="password"
          autocomplete="new-password"
          :placeholder="t(room.hasPassword ? 'manage.passwordNew' : 'create.password')"
          :aria-label="t(room.hasPassword ? 'manage.passwordNew' : 'create.password')"
          data-testid="manage-password"
        />
        <button class="btn" :disabled="busy || !password">{{ t('manage.passwordSet') }}</button>
        <button
          v-if="room.hasPassword && !passwordNeeded"
          type="button"
          class="btn"
          :disabled="busy"
          @click="savePassword('')"
        >
          {{ t('manage.passwordRemove') }}
        </button>
      </form>
      <SettingSwitch
        v-if="capabilities.has('listable-rooms')"
        :label="t('access.open')"
        :hint="t('access.open.hint')"
        :on="room.listable !== Listable.None"
        :disabled="busy"
        data-testid="manage-listable"
        @set="(on) => run(() => api.setListable(room.token, on ? Listable.Users : Listable.None))"
      />
      <template v-if="capabilities.has('webinary-lobby')">
        <SettingSwitch
          :label="t('manage.lobby')"
          :hint="t('manage.lobbyHint')"
          :on="room.lobbyState === 1"
          :disabled="busy"
          data-testid="manage-lobby"
          @set="setLobby"
        />
        <label v-if="room.lobbyState === 1" class="option">
          {{ t('manage.lobbyUntil') }}
          <input v-model="until" class="field" type="datetime-local" @change="setLobby(true)" />
        </label>
      </template>
    </section>

    <section v-if="group" class="part">
      <h3>{{ t('manage.rights') }}</h3>
      <template v-if="capabilities.has('conversation-permissions')">
        <SettingSwitch
          v-for="[right, flag] in RIGHTS"
          :key="right"
          :label="t(`manage.right.${right}`)"
          :on="(rights & flag) !== 0"
          :disabled="busy"
          :data-testid="`right-${right}`"
          @set="(on) => setRight(flag, on)"
        />
      </template>
      <SettingSwitch
        v-if="capabilities.has('mention-permissions')"
        :label="t('manage.mentionAll')"
        :on="room.mentionPermissions === 0"
        :disabled="busy"
        @set="(on) => run(() => api.setMentionPermissions(room.token, on ? 0 : 1))"
      />
      <SettingSwitch
        v-if="capabilities.has('read-only-rooms')"
        :label="t('manage.readOnly')"
        :hint="t('manage.readOnlyHint')"
        :on="room.readOnly === 1"
        :disabled="busy"
        data-testid="manage-readonly"
        @set="(on) => run(() => api.setReadOnly(room.token, on))"
      />
      <SettingSwitch
        v-if="capabilities.config('call', 'recording-consent', 0) === 2"
        :label="t('manage.consent')"
        :hint="t('manage.consentHint')"
        :on="room.recordingConsent === 1"
        :disabled="busy || room.hasCall"
        @set="(on) => run(() => api.setRecordingConsent(room.token, on))"
      />
    </section>

    <section class="part">
      <h3>{{ t('manage.messages') }}</h3>
      <label v-if="capabilities.has('message-expiration')" class="option">
        {{ t('manage.expiration') }}
        <select
          class="field"
          :value="room.messageExpiration"
          :disabled="busy"
          data-testid="manage-expiration"
          @change="
            run(() =>
              api.setMessageExpiration(room.token, Number(($event.target as HTMLSelectElement).value)),
            )
          "
        >
          <option v-for="seconds in times" :key="seconds" :value="seconds">{{ timeName(seconds) }}</option>
        </select>
      </label>
    </section>

    <section v-if="bans.length" class="part">
      <h3>{{ t('manage.bans') }}</h3>
      <div v-for="ban in bans" :key="ban.id" class="item">
        <span class="grow">
          <span class="ellipsis block">{{ ban.displayName }}</span>
          <span class="small muted ellipsis block"
            >{{ formatDateTime(ban.bannedTime * 1000) }} {{ ban.internalNote }}</span
          >
        </span>
        <button class="btn" :disabled="busy" @click="unban(ban.id)">{{ t('manage.unban') }}</button>
      </div>
    </section>

    <section class="part">
      <button v-if="capabilities.has('clear-history')" class="item danger" @click="clear">
        <Eraser :size="19" aria-hidden="true" /> {{ t('manage.clear') }}
      </button>
      <button
        v-if="room.canDeleteConversation"
        class="item danger"
        data-testid="delete-conversation"
        @click="destroy"
      >
        <Trash2 :size="19" aria-hidden="true" /> {{ t('manage.delete') }}
      </button>
    </section>
  </div>
</template>

<style scoped>
.manage,
.part {
  display: grid;
  gap: 8px;
}
.manage {
  gap: 22px;
}
.identity {
  flex-wrap: wrap;
}
.identity .field {
  width: auto;
}
.address {
  flex-wrap: wrap;
  padding: 0 12px;
}
.address .field {
  width: auto;
  min-width: 160px;
}
.address code {
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--surface-2);
}
.address .btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.option {
  padding: 0 12px;
}
.danger {
  color: var(--danger);
}
</style>
