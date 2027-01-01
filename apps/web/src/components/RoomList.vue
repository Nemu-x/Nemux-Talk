<script setup lang="ts">
import { AtSign, BellOff, Phone, Search, Star } from '@lucide/vue'
import { NotificationLevel, type Room } from '@nemux/shared'
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { formatListTime, t } from '../i18n'
import { errorText } from '../lib/errors'
import { previewText } from '../lib/markdown'
import { services } from '../lib/services'
import { isGroup } from '../lib/urls'
import { filterRooms, type RoomFilter, useRooms } from '../stores/rooms'
import { useSettings } from '../stores/settings'
import AvatarImage from './AvatarImage.vue'

const rooms = useRooms()
const settings = useSettings()
const route = useRoute()
const router = useRouter()
const query = ref('')
const filter = ref<RoomFilter>('all')
const filters: RoomFilter[] = ['all', 'unread', 'groups', 'archived']
const visible = computed(() => filterRooms(rooms.sorted, filter.value, query.value))

// Rows have a fixed height, so only those on screen need to exist.
const scroller = useTemplateRef<HTMLElement>('scroller')
const search = useTemplateRef<HTMLInputElement>('search')
const scrollTop = ref(0)
const height = ref(600)
const rowHeight = computed(() => (settings.values.compact ? 54 : 68))
const first = computed(() => Math.max(0, Math.floor(scrollTop.value / rowHeight.value) - 6))
const slice = computed(() =>
  visible.value.slice(first.value, first.value + Math.ceil(height.value / rowHeight.value) + 12),
)

const observer = new ResizeObserver(([entry]) => (height.value = entry?.contentRect.height ?? 600))
function shortcut(event: KeyboardEvent) {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    search.value?.focus()
  }
}
onMounted(() => {
  if (scroller.value) observer.observe(scroller.value)
  addEventListener('keydown', shortcut)
})
onBeforeUnmount(() => {
  observer.disconnect()
  removeEventListener('keydown', shortcut)
})

function preview(room: Room): string {
  const message = room.lastMessage
  if (!message) return ''
  if (message.deleted) return t('chat.deleted')
  const text = previewText(message)
  if (message.systemMessage) return text
  const own = message.actorType === 'users' && message.actorId === services().user.id
  if (own) return `${t('common.you')}: ${text}`
  return isGroup(room) ? `${message.actorDisplayName}: ${text}` : text
}
</script>

<template>
  <section class="rooms" :aria-label="t('nav.chats')">
    <header>
      <h1>{{ t('nav.chats') }}</h1>
      <label class="search">
        <Search :size="18" aria-hidden="true" />
        <input
          ref="search"
          v-model="query"
          type="search"
          :placeholder="t('common.search')"
          :aria-label="t('common.search')"
        />
      </label>
      <div class="filters" role="group">
        <button v-for="name in filters" :key="name" :aria-pressed="filter === name" @click="filter = name">
          {{ t(`chats.filter.${name}`) }}
        </button>
      </div>
    </header>
    <div ref="scroller" class="scroller" @scroll.passive="scrollTop = scroller?.scrollTop ?? 0">
      <p v-if="rooms.error && !rooms.loaded" class="hint" role="alert">
        {{ errorText(rooms.error) }}
        <button class="btn" @click="rooms.refresh(true)">{{ t('common.retry') }}</button>
      </p>
      <p v-else-if="!rooms.loaded" class="hint muted">{{ t('common.loading') }}</p>
      <p v-else-if="!visible.length" class="hint muted">{{ t('chats.empty') }}</p>
      <ul class="list" :style="{ height: `${visible.length * rowHeight}px` }">
        <li
          v-for="(room, index) in slice"
          :key="room.token"
          :style="{ transform: `translateY(${(first + index) * rowHeight}px)`, height: `${rowHeight}px` }"
        >
          <button
            class="room"
            :class="{ current: route.params.token === room.token }"
            :aria-current="route.params.token === room.token ? 'true' : undefined"
            data-testid="room"
            @click="router.push({ name: 'chat', params: { token: room.token } })"
          >
            <AvatarImage :room="room" :size="settings.values.compact ? 38 : 48" :status="room.status" />
            <span class="grow">
              <span class="line">
                <Star v-if="room.isFavorite" :size="13" aria-hidden="true" />
                <strong class="ellipsis grow">{{ room.displayName }}</strong>
                <BellOff
                  v-if="room.notificationLevel === NotificationLevel.Never"
                  :size="14"
                  class="muted"
                  aria-hidden="true"
                />
                <time class="small muted">{{ formatListTime(room.lastActivity) }}</time>
              </span>
              <span class="line">
                <span v-if="room.hasCall" class="call ellipsis grow"
                  ><Phone :size="14" /> {{ t('chats.activeCall') }}</span
                >
                <span v-else class="muted ellipsis grow">{{ preview(room) }}</span>
                <AtSign v-if="room.unreadMention" :size="16" class="mention" aria-hidden="true" />
                <span
                  v-if="room.unreadMessages"
                  class="badge"
                  :class="{ strong: room.unreadMention || !isGroup(room) }"
                  :aria-label="t('chats.unread', { count: room.unreadMessages })"
                >
                  {{ room.unreadMessages > 99 ? '99+' : room.unreadMessages }}
                </span>
              </span>
            </span>
          </button>
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
.rooms {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--surface);
}
header {
  display: grid;
  gap: 10px;
  padding: calc(14px + env(safe-area-inset-top)) 14px 8px;
}
.search {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 12px;
  border-radius: 12px;
  background: var(--surface-2);
}
.search input {
  flex: 1;
  min-width: 0;
  height: 42px;
  border: 0;
  outline: 0;
  background: none;
}
.search:focus-within {
  outline: 2px solid var(--accent);
}
.filters {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  scrollbar-width: none;
}
.filters button {
  flex: none;
  min-height: 34px;
  padding: 0 12px;
  border-radius: 17px;
  background: var(--surface-2);
}
.filters button[aria-pressed='true'] {
  background: var(--accent);
  color: var(--on-accent);
}
.scroller {
  flex: 1;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.list {
  position: relative;
}
li {
  position: absolute;
  inset-inline: 6px;
}
.room {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  height: 100%;
  padding: 0 8px;
  text-align: start;
}
.room:hover {
  background: var(--hover);
}
.room.current {
  background: var(--own);
}
.line {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 23px;
}
.call {
  color: var(--ok);
}
.mention {
  color: var(--link);
}
.hint {
  display: grid;
  justify-items: center;
  gap: 12px;
  padding: 32px 16px;
  text-align: center;
}
</style>
