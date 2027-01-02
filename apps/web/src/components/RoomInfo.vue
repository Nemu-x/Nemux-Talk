<script setup lang="ts">
import {
  ArrowLeft,
  Bell,
  BellOff,
  MessagesSquare,
  Phone,
  Star,
  StarOff,
  UserPlus,
  Video,
  X,
} from '@lucide/vue'
import {
  MODERATOR_TYPES,
  NotificationLevel,
  Permission,
  type RichObject,
  type Room,
  RoomType,
} from '@nemux/shared'
import { computed, ref, useTemplateRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { t } from '../i18n'
import { errorText } from '../lib/errors'
import { services } from '../lib/services'
import { isGroup } from '../lib/urls'
import { useCall } from '../stores/call'
import { useRooms } from '../stores/rooms'
import { useUi } from '../stores/ui'
import AvatarImage from './AvatarImage.vue'
import ParticipantList from './ParticipantList.vue'
import RoomManage from './RoomManage.vue'
import RoomMedia from './RoomMedia.vue'
import SettingSwitch from './SettingSwitch.vue'

const props = defineProps<{ room: Room; narrow: boolean }>()
const emit = defineEmits<{
  close: []
  threads: []
  jump: [id: number]
  media: [file: RichObject, all: RichObject[]]
}>()
const { api, capabilities } = services()
const rooms = useRooms()
const call = useCall()
const ui = useUi()
const router = useRouter()
const people = useTemplateRef<InstanceType<typeof ParticipantList>>('people')

type Tab = 'people' | 'media' | 'manage'
const moderator = computed(() => MODERATOR_TYPES.includes(props.room.participantType))
const talk = computed(() => isGroup(props.room) || props.room.type === RoomType.OneToOne)
const tabs = computed<Tab[]>(() => [
  ...(talk.value ? (['people'] as const) : []),
  'media',
  // A conversation of another server is managed there.
  ...(talk.value && moderator.value && !props.room.remoteServer ? (['manage'] as const) : []),
])
const tab = ref<Tab>('people')
watch(
  () => [props.room.token, tabs.value.join()],
  () => {
    if (!tabs.value.includes(tab.value)) tab.value = tabs.value[0]!
  },
  { immediate: true },
)

async function attempt(action: () => Promise<unknown>) {
  try {
    await action()
  } catch (error) {
    ui.toast(errorText(error), 'error')
  }
}
const set = (change: Partial<Room>, action: () => Promise<unknown>) =>
  attempt(async () => {
    await action()
    rooms.patch(props.room.token, change)
  })
const muted = computed(() => props.room.notificationLevel === NotificationLevel.Never)
const usual = computed(() =>
  props.room.type === RoomType.OneToOne ? NotificationLevel.Always : NotificationLevel.Mention,
)
const setLevel = (level: number) =>
  set({ notificationLevel: level }, () => api.setNotificationLevel(props.room.token, level))
const canCall = computed(() => {
  const { room } = props
  if (!talk.value || !capabilities.callsEnabled || room.readOnly) return false
  if (!services().config.features.audioCalls) return false
  return room.hasCall ? (room.permissions & Permission.JoinCall) !== 0 : room.canStartCall
})
async function leave() {
  const sure = await ui.ask({
    title: t('info.leaveTitle', { name: props.room.displayName }),
    text: t(isGroup(props.room) ? 'info.leaveText' : 'info.leaveDirect'),
    confirm: t('info.leave'),
    danger: true,
  })
  if (!sure) return
  await attempt(async () => {
    const { token } = props.room
    await api.leaveConversation(token)
    rooms.remove(token)
    void router.push({ name: 'chats' })
  })
}
function addPeople() {
  tab.value = 'people'
  people.value?.add()
}
const selected = (event: Event) => Number((event.target as HTMLSelectElement).value)
</script>

<template>
  <aside
    :class="{ page: narrow || tab === 'manage', narrow }"
    :aria-label="t('info.title')"
    data-testid="room-info"
  >
    <header class="row">
      <button class="icon-btn leave" :aria-label="t('common.back')" @click="emit('close')">
        <ArrowLeft :size="22" />
      </button>
      <h2 class="grow">{{ t('info.title') }}</h2>
      <button class="icon-btn close" :aria-label="t('common.close')" @click="emit('close')">
        <X :size="20" />
      </button>
    </header>
    <div class="body">
      <div class="head">
        <AvatarImage :room="room" :size="88" :status="room.status" />
        <h2>{{ room.displayName }}</h2>
        <p v-if="room.statusMessage" class="small muted">{{ room.statusIcon }} {{ room.statusMessage }}</p>
        <p v-if="room.description" class="muted description">{{ room.description }}</p>
        <p v-if="room.remoteServer" class="small muted">{{ t('info.remote') }}</p>
      </div>
      <div class="actions">
        <button v-if="canCall" @click="call.prepare(room.token, false)">
          <Phone :size="20" aria-hidden="true" /> {{ t(room.hasCall ? 'call.join' : 'info.call') }}
        </button>
        <button
          v-if="canCall && services().config.features.videoCalls"
          @click="call.prepare(room.token, true)"
        >
          <Video :size="20" aria-hidden="true" /> {{ t('info.video') }}
        </button>
        <button data-testid="info-mute" @click="setLevel(muted ? usual : NotificationLevel.Never)">
          <component :is="muted ? Bell : BellOff" :size="20" aria-hidden="true" />
          {{ t(muted ? 'info.unmute' : 'info.mute') }}
        </button>
        <button
          @click="set({ isFavorite: !room.isFavorite }, () => api.setFavorite(room.token, !room.isFavorite))"
        >
          <component :is="room.isFavorite ? StarOff : Star" :size="20" aria-hidden="true" />
          {{ t(room.isFavorite ? 'info.unfavorite' : 'info.favorite') }}
        </button>
        <button v-if="talk && !room.remoteServer && moderator" @click="addPeople">
          <UserPlus :size="20" aria-hidden="true" /> {{ t('info.addShort') }}
        </button>
      </div>

      <div class="chips tabs" role="tablist">
        <button
          v-for="name in tabs"
          :key="name"
          class="chip"
          role="tab"
          :aria-selected="tab === name"
          :aria-pressed="tab === name"
          :data-testid="`info-${name}`"
          @click="tab = name"
        >
          {{ t(`info.tab.${name}`) }}
        </button>
      </div>
      <ParticipantList v-if="talk" v-show="tab === 'people'" ref="people" :room="room" />
      <RoomMedia
        v-if="tab === 'media'"
        :room="room"
        @jump="emit('jump', $event)"
        @media="(file, all) => emit('media', file, all)"
      />
      <RoomManage v-if="tab === 'manage'" :room="room" />

      <section v-if="tab !== 'manage'" class="own">
        <h3>{{ t('info.forMe') }}</h3>
        <label class="option">
          {{ t('info.notifications') }}
          <select
            class="field"
            :value="room.notificationLevel"
            data-testid="notification-level"
            @change="setLevel(selected($event))"
          >
            <option v-if="room.notificationLevel === 0" :value="0">{{ t('info.notify.0') }}</option>
            <option v-for="level in [1, 2, 3]" :key="level" :value="level">
              {{ t(`info.notify.${level}`) }}
            </option>
          </select>
        </label>
        <SettingSwitch
          v-if="capabilities.has('notification-calls') && talk"
          :label="t('info.callNotifications')"
          :on="room.notificationCalls === 1"
          @set="
            (on) =>
              set({ notificationCalls: Number(on) }, () => api.setCallNotifications(room.token, Number(on)))
          "
        />
        <SettingSwitch
          v-if="capabilities.has('important-conversations')"
          :label="t('info.important')"
          :hint="t('info.importantHint')"
          :on="room.isImportant"
          @set="(on) => set({ isImportant: on }, () => api.setImportant(room.token, on))"
        />
        <SettingSwitch
          v-if="capabilities.has('sensitive-conversations')"
          :label="t('info.sensitive')"
          :hint="t('info.sensitiveHint')"
          :on="room.isSensitive"
          @set="(on) => set({ isSensitive: on }, () => api.setSensitive(room.token, on))"
        />
        <SettingSwitch
          v-if="capabilities.has('archived-conversations-v2')"
          :label="t('info.archive')"
          :on="room.isArchived ?? false"
          @set="(on) => set({ isArchived: on }, () => api.setArchived(room.token, on))"
        />
        <button
          v-if="capabilities.has('chat-unread')"
          class="item"
          @click="set({ unreadMessages: 1 }, () => api.markUnread(room.token))"
        >
          {{ t('info.markUnread') }}
        </button>
        <button v-if="capabilities.has('threads')" class="item" @click="emit('threads')">
          <MessagesSquare :size="19" aria-hidden="true" /> {{ t('chat.threads') }}
        </button>
        <button
          v-if="room.canLeaveConversation"
          class="item danger"
          data-testid="leave-conversation"
          @click="leave"
        >
          {{ t('info.leave') }}
        </button>
      </section>
    </div>
  </aside>
</template>

<style scoped>
aside {
  display: flex;
  flex: none;
  flex-direction: column;
  width: 340px;
  background: var(--surface);
  border-inline-start: 1px solid var(--line);
}
header {
  min-height: calc(57px + env(safe-area-inset-top));
  padding: calc(6px + env(safe-area-inset-top)) 8px 6px 16px;
  border-bottom: 1px solid var(--line);
}
.leave {
  display: none;
}
.body {
  display: grid;
  gap: 16px;
  align-content: start;
  padding: 16px 12px calc(24px + env(safe-area-inset-bottom));
  overflow-y: auto;
  overscroll-behavior: contain;
}
.body > * {
  min-width: 0;
}
.head {
  display: grid;
  justify-items: center;
  gap: 6px;
  text-align: center;
  overflow-wrap: anywhere;
}
.description {
  white-space: pre-line;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
}
.actions button {
  display: grid;
  justify-items: center;
  align-content: center;
  gap: 3px;
  min-width: 72px;
  min-height: 58px;
  padding: 4px 8px;
  font-size: 0.85em;
  background: var(--surface-2);
}
.actions button:hover {
  background: var(--hover);
}
.tabs {
  justify-content: center;
}
.own {
  display: grid;
  gap: 2px;
  padding-top: 14px;
  border-top: 1px solid var(--line);
}
.own h3 {
  padding: 0 12px 4px;
  font-size: 1em;
}
.option {
  padding: 0 12px;
}
.danger {
  color: var(--danger);
}
/* Without space beside the messages, and for managing, it is a page of its own. */
aside.page {
  position: absolute;
  inset: 0;
  z-index: 25;
  width: auto;
  padding: 0;
  overflow: visible;
  border: 0;
}
aside.page .body {
  width: min(720px, 100%);
  margin-inline: auto;
}
aside.narrow .leave {
  display: inline-grid;
}
aside.narrow .close {
  display: none;
}
aside.narrow header {
  padding-inline-start: 8px;
}
</style>
