<script setup lang="ts">
import { X } from '@lucide/vue'
import { type ContactSuggestion, MODERATOR_TYPES, type Participant, type Room } from '@nemux/shared'
import { computed, ref, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { t } from '../i18n'
import { errorText } from '../lib/errors'
import { services } from '../lib/services'
import { isGroup } from '../lib/urls'
import { useRooms } from '../stores/rooms'
import { useUi } from '../stores/ui'
import AvatarImage from './AvatarImage.vue'
import ContactSearch from './ContactSearch.vue'

const props = defineProps<{ room: Room }>()
const emit = defineEmits<{ close: []; threads: [] }>()
const { api, capabilities } = services()
const rooms = useRooms()
const ui = useUi()
const router = useRouter()
const participants = shallowRef<Participant[]>([])
const adding = ref(false)
const confirming = ref(false)
const moderator = computed(() => MODERATOR_TYPES.includes(props.room.participantType))

async function attempt(action: () => Promise<unknown>) {
  try {
    await action()
  } catch (error) {
    ui.toast(errorText(error), 'error')
  }
}
const load = () => attempt(async () => (participants.value = await api.participants(props.room.token)))
watch(() => props.room.token, load, { immediate: true })

const set = (change: Partial<Room>, action: () => Promise<void>) =>
  attempt(async () => {
    await action()
    rooms.patch(props.room.token, change)
  })
const add = (contact: ContactSuggestion) =>
  attempt(async () => {
    await api.addParticipant(props.room.token, contact.id, contact.source || 'users')
    await load()
  })
const leave = () =>
  attempt(async () => {
    const { token } = props.room
    await api.leaveConversation(token)
    rooms.remove(token)
    void router.push({ name: 'chats' })
  })
const checked = (event: Event) => (event.target as HTMLInputElement).checked
const selected = (event: Event) => Number((event.target as HTMLSelectElement).value)
</script>

<template>
  <aside :aria-label="t('info.title')">
    <button class="icon-btn close" :aria-label="t('common.close')" @click="emit('close')">
      <X :size="20" />
    </button>
    <div class="head">
      <AvatarImage :room="room" :size="88" />
      <h2>{{ room.displayName }}</h2>
      <p v-if="room.description" class="muted">{{ room.description }}</p>
    </div>
    <label class="item">
      <span class="grow">{{ t('info.favorite') }}</span>
      <input
        type="checkbox"
        :checked="room.isFavorite"
        @change="set({ isFavorite: checked($event) }, () => api.setFavorite(room.token, checked($event)))"
      />
    </label>
    <label v-if="capabilities.has('archived-conversations-v2')" class="item">
      <span class="grow">{{ t('info.archive') }}</span>
      <input
        type="checkbox"
        :checked="room.isArchived"
        @change="set({ isArchived: checked($event) }, () => api.setArchived(room.token, checked($event)))"
      />
    </label>
    <label class="item">
      <span class="grow">{{ t('info.notifications') }}</span>
      <select
        class="field select"
        :value="room.notificationLevel"
        @change="
          set({ notificationLevel: selected($event) }, () =>
            api.setNotificationLevel(room.token, selected($event)),
          )
        "
      >
        <option v-if="room.notificationLevel === 0" :value="0">{{ t('info.notify.0') }}</option>
        <option v-for="level in [1, 2, 3]" :key="level" :value="level">
          {{ t(`info.notify.${level}`) }}
        </option>
      </select>
    </label>
    <label v-if="capabilities.has('notification-calls')" class="item">
      <span class="grow">{{ t('info.callNotifications') }}</span>
      <input
        type="checkbox"
        :checked="room.notificationCalls === 1"
        @change="
          set({ notificationCalls: Number(checked($event)) }, () =>
            api.setCallNotifications(room.token, Number(checked($event))),
          )
        "
      />
    </label>
    <button
      v-if="capabilities.has('chat-unread')"
      class="item"
      @click="set({ unreadMessages: 1 }, () => api.markUnread(room.token))"
    >
      {{ t('info.markUnread') }}
    </button>
    <button v-if="capabilities.has('threads')" class="item" @click="emit('threads')">
      {{ t('chat.threads') }}
    </button>

    <h2 class="section">{{ t('info.participants') }} ({{ participants.length }})</h2>
    <button v-if="moderator && isGroup(room)" class="btn" @click="adding = !adding">
      {{ t('info.add') }}
    </button>
    <ContactSearch v-if="adding" :token="room.token" @pick="add" />
    <ul class="list">
      <li v-for="person in participants" :key="person.attendeeId" class="item person">
        <AvatarImage
          :user-id="person.actorType === 'users' ? person.actorId : null"
          :name="person.displayName"
          :size="36"
          :status="person.status"
        />
        <span class="grow ellipsis">{{ person.displayName }}</span>
        <span v-if="MODERATOR_TYPES.includes(person.participantType) && isGroup(room)" class="small muted">{{
          t('info.moderator')
        }}</span>
      </li>
    </ul>
    <template v-if="room.canLeaveConversation">
      <button v-if="!confirming" class="btn danger" @click="confirming = true">{{ t('info.leave') }}</button>
      <div v-else class="row">
        <span class="grow">{{ t('info.leaveConfirm') }}</span>
        <button class="btn danger" @click="leave">{{ t('common.yes') }}</button>
        <button class="btn" @click="confirming = false">{{ t('common.no') }}</button>
      </div>
    </template>
  </aside>
</template>

<style scoped>
aside {
  position: relative;
  width: 320px;
  padding: calc(12px + env(safe-area-inset-top)) 12px 24px;
  overflow-y: auto;
  background: var(--surface);
  border-inline-start: 1px solid var(--line);
  overscroll-behavior: contain;
}
.close {
  position: absolute;
  inset-inline-end: 8px;
}
.head {
  display: grid;
  justify-items: center;
  gap: 8px;
  padding: 24px 0 12px;
  text-align: center;
  overflow-wrap: anywhere;
}
.section {
  margin: 18px 12px 8px;
}
.person {
  content-visibility: auto;
  contain-intrinsic-size: auto 56px;
}
.select {
  width: auto;
}
@media (max-width: 1100px) {
  aside {
    position: fixed;
    inset: 0;
    z-index: 25;
    width: auto;
    border: 0;
  }
}
</style>
