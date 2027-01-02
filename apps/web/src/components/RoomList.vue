<script lang="ts">
/** Where the list was, for everybody who comes back to it. */
let remembered = 0
const SECTION = 32
const LONG_PRESS_MS = 500
</script>

<script setup lang="ts">
import { AtSign, BellOff, MoreVertical, Phone, Plus, Search, Star } from '@lucide/vue'
import { NotificationLevel, type Room } from '@nemux/shared'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { formatListTime, t } from '../i18n'
import { errorText } from '../lib/errors'
import { previewText } from '../lib/markdown'
import { services } from '../lib/services'
import { isGroup } from '../lib/urls'
import { useCall } from '../stores/call'
import { useCreate } from '../stores/create'
import { filterRooms, type RoomFilter, useRooms } from '../stores/rooms'
import { useSettings } from '../stores/settings'
import AvatarImage from './AvatarImage.vue'
import RoomMenu from './RoomMenu.vue'
import SearchResults from './SearchResults.vue'

const rooms = useRooms()
const settings = useSettings()
const create = useCreate()
const call = useCall()
const route = useRoute()
const router = useRouter()
const query = ref('')
const filters = computed<{ name: RoomFilter; label: string }[]>(() => [
  ...(['all', 'unread', 'groups'] as const).map((name) => ({ name, label: t(`chats.filter.${name}`) })),
  ...rooms.tags.map((tag) => ({ name: `tag:${tag.id}` as const, label: tag.name })),
  { name: 'archived', label: t('chats.filter.archived') },
])
const visible = computed(() => filterRooms(rooms.sorted, rooms.filter, ''))

// Rows have a known height, so only those on screen need to exist.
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
/** Favourites have a part of their own, unless they are everything there is. */
const rows = computed(() => {
  const favorites = visible.value.filter((room) => room.isFavorite).length
  const split = favorites > 0 && favorites < visible.value.length
  const out: { key: string; top: number; room?: Room; label?: string }[] = []
  let top = 0
  const section = (key: string, label: string) => {
    out.push({ key, top, label })
    top += SECTION
  }
  visible.value.forEach((room, index) => {
    if (split && index === 0) section('favorites', t('chats.favorites'))
    if (split && index === favorites) section('others', t('chats.others'))
    out.push({ key: room.token, top, room })
    top += rowHeight.value
  })
  return { items: out, height: top }
})
const slice = computed(() => {
  const margin = rowHeight.value * 6
  const from = scrollTop.value - margin
  const to = scrollTop.value + height.value + margin
  return rows.value.items.filter((row) => row.top + rowHeight.value > from && row.top < to)
})

/** A hidden list, on a phone with an open conversation, has no height and forgets where it was. */
const observer = new ResizeObserver(([entry]) => {
  const now = entry?.contentRect.height ?? 0
  if (!now) return
  height.value = now
  if (scroller.value && scroller.value.scrollTop !== remembered) scroller.value.scrollTop = remembered
})
function onScroll() {
  clearTimeout(pressing)
  if (!scroller.value?.clientHeight) return
  remembered = scrollTop.value = scroller.value.scrollTop
}
watch(
  () => rooms.filter,
  () => {
    if (scroller.value) scroller.value.scrollTop = 0
  },
)
/** To the next conversation without the mouse. */
function step(by: 1 | -1) {
  const index = visible.value.findIndex((room) => room.token === route.params.token)
  const room = visible.value[index < 0 ? 0 : index + by]
  const element = scroller.value
  if (!room || !element) return
  open(room)
  const top = rows.value.items.find((row) => row.room === room)?.top ?? 0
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
  clearTimeout(pressing)
  removeEventListener('keydown', shortcut)
})

const open = (room: Room) => router.push({ name: 'chat', params: { token: room.token } })
const showInfo = (room: Room) =>
  router.push({ name: 'chat', params: { token: room.token }, query: { info: '1' } })

// --- the menu: right button, long press, or the button that the keyboard reaches
const menu = shallowRef<{ token: string; x: number; y: number } | null>(null)
const menuRoom = computed(() => rooms.byToken.get(menu.value?.token ?? ''))
let pressing: ReturnType<typeof setTimeout> | undefined
/** The click at the end of a long press is not meant for the conversation. */
let pressed = false
function press(event: PointerEvent, room: Room) {
  pressed = false
  if (event.pointerType !== 'touch') return
  const { clientX: x, clientY: y } = event
  clearTimeout(pressing)
  pressing = setTimeout(() => {
    pressed = true
    menu.value = { token: room.token, x, y }
  }, LONG_PRESS_MS)
}
const release = () => clearTimeout(pressing)
function click(room: Room) {
  if (pressed) pressed = false
  else void open(room)
}
function menuAt(event: MouseEvent, room: Room) {
  clearTimeout(pressing)
  if (menu.value) return
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
  const mouse = event.type === 'contextmenu' && event.clientX > 0
  menu.value = {
    token: room.token,
    x: mouse ? event.clientX : box.left,
    y: mouse ? event.clientY : box.bottom,
  }
}

function preview(room: Room): string {
  const message = room.lastMessage
  // Talk does not hide the text of sensitive conversations from the API.
  if (!message || room.isSensitive) return ''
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
      <div class="row">
        <h1 class="grow">{{ t('nav.chats') }}</h1>
        <button
          class="icon-btn plus"
          :aria-label="t('create.title')"
          data-testid="new-conversation"
          @click="create.open()"
        >
          <Plus :size="22" />
        </button>
      </div>
      <label class="search">
        <Search :size="18" aria-hidden="true" />
        <input
          ref="search"
          v-model="query"
          type="search"
          :placeholder="t('chats.search')"
          :aria-label="t('chats.search')"
          data-testid="chats-search"
          @keydown.esc="query = ''"
        />
      </label>
      <div v-if="!query.trim()" class="filters" role="group" :aria-label="t('chats.filters')">
        <button
          v-for="item in filters"
          :key="item.name"
          class="chip"
          :aria-pressed="rooms.filter === item.name"
          @click="rooms.filter = item.name"
        >
          {{ item.label }}
        </button>
      </div>
    </header>
    <SearchResults v-if="query.trim()" :query="query.trim()" @done="query = ''" />
    <div v-show="!query.trim()" ref="scroller" class="scroller" @scroll.passive="onScroll">
      <p v-if="rooms.error && !rooms.loaded" class="hint" role="alert">
        {{ errorText(rooms.error) }}
        <button class="btn" @click="rooms.refresh(true)">{{ t('common.retry') }}</button>
      </p>
      <ul v-else-if="!rooms.loaded" class="waiting" :aria-label="t('common.loading')">
        <li v-for="index in 7" :key="index" class="item">
          <span class="skeleton round" /><span class="skeleton grow" />
        </li>
      </ul>
      <div v-else-if="!visible.length" class="hint muted">
        <p>{{ t(rooms.filter === 'all' ? 'chats.empty' : 'chats.emptyFilter') }}</p>
        <button v-if="rooms.filter === 'all'" class="btn primary" @click="create.open()">
          {{ t('create.title') }}
        </button>
        <button v-else class="btn" @click="rooms.filter = 'all'">{{ t('chats.showAll') }}</button>
      </div>
      <ul class="list" :style="{ height: `${rows.height}px` }">
        <li
          v-for="{ key, top, room, label } in slice"
          :key="key"
          :class="{ section: label }"
          :style="{ transform: `translateY(${top}px)`, height: `${label ? SECTION : rowHeight}px` }"
        >
          <template v-if="!room"
            ><Star v-if="key === 'favorites'" :size="13" aria-hidden="true" /> {{ label }}</template
          >
          <template v-else>
            <button
              class="room"
              :class="{ current: route.params.token === room.token, live: room.hasCall }"
              :aria-current="route.params.token === room.token ? 'true' : undefined"
              data-testid="room"
              @click="click(room)"
              @contextmenu.prevent="menuAt($event, room)"
              @pointerdown="press($event, room)"
              @pointerup="release"
              @pointercancel="release"
              @pointermove="$event.pointerType === 'touch' && Math.abs($event.movementY) > 3 && release()"
            >
              <AvatarImage :room="room" :size="avatarSize" :status="room.status" />
              <span class="grow">
                <span class="line">
                  <strong class="ellipsis name">{{ room.displayName }}</strong>
                  <span v-for="tag in rooms.tagsOf(room).slice(0, 2)" :key="tag.id" class="tag ellipsis">{{
                    tag.name
                  }}</span>
                  <BellOff
                    v-if="room.notificationLevel === NotificationLevel.Never"
                    :size="14"
                    class="muted"
                    role="img"
                    :aria-label="t('chats.muted')"
                  />
                  <time class="small muted">{{ formatListTime(room.lastActivity) }}</time>
                </span>
                <span class="line">
                  <span v-if="room.hasCall" class="call ellipsis grow"
                    ><Phone :size="14" aria-hidden="true" /> {{ t('chats.activeCall') }}</span
                  >
                  <span v-else class="muted ellipsis grow">{{ preview(room) }}</span>
                  <AtSign
                    v-if="room.unreadMention"
                    :size="16"
                    class="mention"
                    role="img"
                    :aria-label="t('chats.mentioned')"
                  />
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
            <button
              v-if="room.hasCall && call.token !== room.token"
              class="btn primary join"
              :aria-label="t('chats.joinCall', { name: room.displayName })"
              data-testid="room-join"
              @click="call.prepare(room.token, false)"
            >
              {{ t('call.join') }}
            </button>
            <button
              class="icon-btn options"
              :aria-label="t('chats.options', { name: room.displayName })"
              data-testid="room-options"
              @click="menuAt($event, room)"
            >
              <MoreVertical :size="18" />
            </button>
          </template>
        </li>
      </ul>
    </div>
    <button
      class="fab"
      :aria-label="t('create.title')"
      data-testid="new-conversation-phone"
      @click="create.open()"
    >
      <Plus :size="26" />
    </button>
    <RoomMenu
      v-if="menu && menuRoom"
      :room="menuRoom"
      :x="menu.x"
      :y="menu.y"
      @close="menu = null"
      @info="showInfo(menuRoom)"
    />
  </section>
</template>

<style scoped>
.rooms {
  position: relative;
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
.filters .chip {
  flex: none;
}
.plus {
  color: var(--on-accent);
  background: var(--accent);
}
.plus:hover:not(:disabled) {
  background: var(--accent);
  filter: brightness(1.1);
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
.section {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 10px;
  font-size: 0.82em;
  font-weight: 600;
  color: var(--muted);
}
.waiting {
  margin: 0;
  padding: 0 6px;
  list-style: none;
}
.room {
  /* A long press is for the menu, not for choosing text. */
  -webkit-touch-callout: none;
  user-select: none;
  touch-action: pan-y;
}
.room:hover {
  background: var(--hover);
}
.name {
  flex: 0 1 auto;
}
.line time {
  margin-inline-start: auto;
  flex: none;
}
.tag {
  flex: 0 1 auto;
  max-width: 90px;
  padding: 0 7px;
  border: 1px solid var(--line);
  border-radius: 8px;
  font-size: 0.75em;
  color: var(--muted);
}
.live .line:last-child {
  padding-inline-end: 84px;
}
.join {
  position: absolute;
  inset-inline-end: 10px;
  bottom: 6px;
  min-height: 32px;
  padding: 0 14px;
}
.options {
  position: absolute;
  top: 0;
  inset-inline-end: 2px;
  min-width: 36px;
  min-height: 36px;
  opacity: 0;
  background: var(--surface-2);
}
li:hover .options,
.options:focus-visible {
  opacity: 1;
}
.fab {
  display: none;
}
@media (hover: none) {
  /* There is the long press, and a button that nobody sees would only be hit by accident. */
  .options {
    pointer-events: none;
  }
}
@media (max-width: 767px) {
  .plus {
    display: none;
  }
  .fab {
    position: absolute;
    z-index: 4;
    inset-inline-end: 18px;
    bottom: 18px;
    display: grid;
    place-items: center;
    width: 58px;
    height: 58px;
    border-radius: 20px;
    color: var(--on-accent);
    background: var(--accent);
    box-shadow: var(--shadow);
  }
  .list {
    margin-bottom: 84px;
  }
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
