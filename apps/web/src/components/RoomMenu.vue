<script setup lang="ts">
import { Archive, ArchiveRestore, Bell, BellOff, Check, Info, Mail, MailOpen, Plus, Star, StarOff, Tag } from '@lucide/vue'
import { NotificationLevel, type Room, RoomType } from '@nemux/shared'
import { computed, ref } from 'vue'
import { t } from '../i18n'
import { errorText } from '../lib/errors'
import { services } from '../lib/services'
import { useRooms } from '../stores/rooms'
import { useUi } from '../stores/ui'
import PopMenu from './PopMenu.vue'

const props = defineProps<{ room: Room; x: number; y: number }>()
const emit = defineEmits<{ close: []; info: [] }>()
const { api, capabilities } = services()
const rooms = useRooms()
const ui = useUi()
const tagging = ref(false)
const name = ref('')

async function run(action: () => Promise<unknown>, keep = false) {
  try {
    await action()
  } catch (error) {
    ui.toast(errorText(error), 'error')
  }
  if (!keep) emit('close')
}
const set = (change: Partial<Room>, action: () => Promise<unknown>) =>
  run(async () => {
    await action()
    rooms.patch(props.room.token, change)
  })
const muted = computed(() => props.room.notificationLevel === NotificationLevel.Never)
const unread = computed(() => props.room.unreadMessages > 0)
function read() {
  const { token, lastMessage } = props.room
  if (unread.value)
    return run(async () => {
      await api.markRead(token, lastMessage?.id)
      rooms.read(token, lastMessage?.id ?? props.room.lastReadMessage)
    })
  return set({ unreadMessages: 1 }, () => api.markUnread(token))
}
/** The server takes no "default", so unmuting sets what Talk does without a choice. */
const mute = () => {
  const usual = props.room.type === RoomType.OneToOne ? NotificationLevel.Always : NotificationLevel.Mention
  const wanted = muted.value ? usual : NotificationLevel.Never
  return set({ notificationLevel: wanted }, () => api.setNotificationLevel(props.room.token, wanted))
}
const toggleTag = (id: string) =>
  run(async () => {
    const { tagIds, token } = props.room
    rooms.upsert(
      await api.setTags(token, tagIds.includes(id) ? tagIds.filter((tag) => tag !== id) : [...tagIds, id]),
    )
  }, true)
const addTag = () =>
  run(async () => {
    const tag = await api.createTag(name.value.trim())
    name.value = ''
    await rooms.loadTags()
    if (tag) await toggleTag(tag.id)
  }, true)
</script>

<template>
  <PopMenu
    :x="x"
    :y="y"
    :label="tagging ? t('chats.tags') : room.displayName"
   
    @close="emit('close')"
  >
      <template v-if="!tagging">
        <button data-testid="room-read" @click="read">
          <component :is="unread ? MailOpen : Mail" :size="18" aria-hidden="true" />
          {{ t(unread ? 'chats.markRead' : 'info.markUnread') }}
        </button>
        <button
          data-testid="room-favorite"
          @click="set({ isFavorite: !room.isFavorite }, () => api.setFavorite(room.token, !room.isFavorite))"
        >
          <component :is="room.isFavorite ? StarOff : Star" :size="18" aria-hidden="true" />
          {{ t(room.isFavorite ? 'chats.unfavorite' : 'chats.favorite') }}
        </button>
        <button @click="mute">
          <component :is="muted ? Bell : BellOff" :size="18" aria-hidden="true" />
          {{ t(muted ? 'chats.unmute' : 'chats.mute') }}
        </button>
        <button v-if="capabilities.has('conversation-tags')" data-testid="room-tags" @click="tagging = true">
          <Tag :size="18" aria-hidden="true" /> {{ t('chats.tags') }}
        </button>
        <button
          v-if="capabilities.has('archived-conversations-v2')"
          @click="set({ isArchived: !room.isArchived }, () => api.setArchived(room.token, !room.isArchived))"
        >
          <component :is="room.isArchived ? ArchiveRestore : Archive" :size="18" aria-hidden="true" />
          {{ t(room.isArchived ? 'chats.unarchive' : 'info.archive') }}
        </button>
        <button @click="(emit('info'), emit('close'))">
          <Info :size="18" aria-hidden="true" /> {{ t('info.title') }}
        </button>
      </template>
      <template v-else>
        <button
          v-for="tag in rooms.tags"
          :key="tag.id"
          role="checkbox"
          :aria-checked="room.tagIds.includes(tag.id)"
          @click="toggleTag(tag.id)"
        >
          <span class="grow ellipsis">{{ tag.name }}</span>
          <Check v-if="room.tagIds.includes(tag.id)" :size="18" aria-hidden="true" />
        </button>
        <form class="row new" @submit.prevent="addTag">
          <input
            v-model="name"
            class="field"
            maxlength="250"
            :placeholder="t('chats.newTag')"
            :aria-label="t('chats.newTag')"
            data-testid="new-tag"
          />
          <button class="icon-btn add" :aria-label="t('chats.addTag')" :disabled="!name.trim()">
            <Plus :size="20" />
          </button>
        </form>
      </template>
  </PopMenu>
</template>

<style scoped>
.new {
  padding: 6px;
}
.add {
  width: 44px !important;
  padding: 0 !important;
  justify-content: center;
}
</style>
