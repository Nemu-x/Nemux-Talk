<script lang="ts">
/** Where the list was, for everybody who comes back to it. */
let remembered = 0
</script>

<script setup lang="ts">
import { AtSign, BellOff, Phone, Search, Star } from '@lucide/vue'
import { NotificationLevel, type Room } from '@nemux/shared'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue'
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
const scrollTop = ref(remembered)
const height = ref(600)
const rowHeight = computed(() =>
  Math.max(
    { compact: 54, comfortable: 68, spacious: 80 }[settings.values.density],
    Math.round(settings.values.fontSize * 2.9 + 8),
  ),
)
const avatarSize = computed(() =>
  settings.avatar({ compact: 36, comfortable: 46, spacious: 52 }[settings.values.density]),
)
const first = computed(() => Math.max(0, Math.floor(scrollTop.value / rowHeight.value) - 6))
const slice = computed(() =>
  visible.value.slice(first.value, first.value + Math.ceil(height.value / rowHeight.value) + 12),
)

/** A hidden list, on a phone with an open conversation, has no height and forgets where it was. */
const observer = new ResizeObserver(([entry]) => {
  const now = entry?.contentRect.height ?? 0
  if (!now) return
  height.value = now
  if (scroller.value && scroller.value.scrollTop !== remembered) scroller.value.scrollTop = remembered
})
function onScroll() {
  if (!scroller.value?.clientHeight) return
  remembered = scrollTop.value = scroller.value.scrollTop
}
/** To the next conversation without the mouse. */
function step(by: 1 | -1) {
  const index = visible.value.findIndex((room) => room.token === route.params.token)
  const room = visible.value[index < 0 ? 0 : index + by]
  const element = scroller.value
  if (!room || !element) return
  void router.push({ name: 'chat', params: { token: room.token } })
  const top = visible.value.indexOf(room) * rowHeight.value
  if (top < element.scrollTop) element.scrollTop = top
  else if (top + rowHeight.value > element.scrollTop + element.clientHeight)
    element.scrollTop = top + rowHeight.value - element.clientHeight
}
function shortcut(event: KeyboardEvent) {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    search.value?.focus()
  }
  if (event.altKey && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
    event.preventDefault()
    step(event.key === 'ArrowDown' ? 1 : -1)
  }
}
onMounted(async () => {
  addEventListener('keydown', shortcut)
  await nextTick()
  if (!scroller.value) return
  scroller.value.scrollTop = remembered
  observer.observe(scroller.value)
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
    <div ref="scroller" class="scroller" @scroll.passive="onScroll">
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
            <AvatarImage :room="room" :size="avatarSize" :status="room.status" />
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
  background: var(--sidebar);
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
  --muted: var(--selected-muted);
  background: var(--selected);
  color: var(--selected-text);
}
.line {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 1.45em;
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
