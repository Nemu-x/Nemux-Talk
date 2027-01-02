<script lang="ts">
/** Where somebody stopped reading, as long as the app is open. */
interface Place {
  id: number
  offset: number
}
const positions = new Map<string, Place>()
</script>

<script setup lang="ts">
import {
  ArrowDown, ArrowLeft, Copy, Forward, Info, MessagesSquare, Pencil, Phone, Pin, PinOff, Reply, Search,
  SmilePlus, Trash2, Video, X,
} from '@lucide/vue' // prettier-ignore
import {
  type ChatMessage,
  MODERATOR_TYPES,
  Permission,
  type RichObject,
  RoomType,
  type ThreadInfo,
} from '@nemux/shared'
import {
  type Component,
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  useTemplateRef,
  watch,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AvatarImage from '../components/AvatarImage.vue'
import ChatComposer from '../components/ChatComposer.vue'
import EmojiPicker from '../components/EmojiPicker.vue'
import MediaViewer from '../components/MediaViewer.vue'
import MessageItem from '../components/MessageItem.vue'
import RoomInfo from '../components/RoomInfo.vue'
import RoomPicker from '../components/RoomPicker.vue'
import { dayKey, formatDay, formatTime, t } from '../i18n'
import { closeWithBack } from '../lib/back'
import { errorText } from '../lib/errors'
import { vFocusInside } from '../lib/focus'
import { plainText, previewText } from '../lib/markdown'
import { services } from '../lib/services'
import { isGroup } from '../lib/urls'
import { useCall } from '../stores/call'
import { useChat } from '../stores/chat'
import { useRealtime } from '../stores/realtime'
import { useSettings } from '../stores/settings'
import { useUi } from '../stores/ui'

const chat = useChat()
const call = useCall()
const realtime = useRealtime()
const ui = useUi()
const settings = useSettings()
const route = useRoute()
const router = useRouter()
const capabilities = services().capabilities
const me = services().user.id
const { features } = services().config

const root = useTemplateRef<HTMLElement>('root')
/** Too small for messages and information side by side. */
const narrow = ref(false)
const scroller = useTemplateRef<HTMLElement>('scroller')
const content = useTemplateRef<HTMLElement>('content')
const composer = useTemplateRef<InstanceType<typeof ChatComposer>>('composer')
const atBottom = ref(true)
/** While the old place is looked for, only that moves the messages. */
let returning = false
const replyTo = shallowRef<ChatMessage | null>(null)
const editing = shallowRef<ChatMessage | null>(null)
const menu = shallowRef<{
  message: ChatMessage
  kind: 'menu' | 'emoji'
  style: Record<string, string>
} | null>(null)
const forwarding = shallowRef<ChatMessage | null>(null)
const media = shallowRef<RichObject | null>(null)
const showInfo = ref(false)
const searching = ref(false)
const term = ref('')
const found = shallowRef<{ id: number; title: string; subline: string }[] | null>(null)
const threads = shallowRef<ThreadInfo[] | null>(null)
const highlighted = ref(0)
const pinned = shallowRef<ChatMessage | null>(null)
const dragging = ref(false)

const room = computed(() => chat.room)
const moderator = computed(() => MODERATOR_TYPES.includes(room.value?.participantType ?? 0))
const may = (permission: number) => ((room.value?.permissions ?? 0) & permission) !== 0
const blocked = computed(() => {
  if (!room.value) return null
  if (room.value.readOnly) return t('chat.readOnly')
  if (room.value.lobbyState === 1 && !moderator.value && !may(Permission.IgnoreLobby)) return t('chat.lobby')
  return may(Permission.Chat) ? null : t('chat.noPermission')
})
const canReact = computed(
  () =>
    capabilities.has('reactions') &&
    !room.value?.readOnly &&
    may(capabilities.has('react-permission') ? Permission.React : Permission.Chat),
)
const canCall = computed(() => {
  const current = room.value
  if (!current || !capabilities.callsEnabled || current.readOnly) return false
  if (current.type === RoomType.NoteToSelf || current.type === RoomType.Changelog) return false
  if (!features.audioCalls) return false
  return current.hasCall ? may(Permission.JoinCall) : current.canStartCall
})
const typingText = computed(() => {
  const names = [...realtime.typing.values()].map((entry) => entry.name)
  return names.length ? t('chat.typing', { count: names.length, name: names[0]! }) : ''
})

const rows = computed(() =>
  chat.messages.map((message, index, all) => {
    const previous = all[index - 1]
    const day = !previous || dayKey(previous.timestamp) !== dayKey(message.timestamp)
    const unread =
      chat.unreadFrom > 0 && message.id > chat.unreadFrom && (previous?.id ?? 0) <= chat.unreadFrom
    return {
      message,
      day,
      unread,
      grouped:
        settings.values.grouping &&
        !day &&
        !unread &&
        !previous?.systemMessage &&
        previous?.actorId === message.actorId &&
        previous.actorType === message.actorType &&
        message.timestamp - previous.timestamp < 300,
    }
  }),
)

watch(
  () => [String(route.params.token), Number(route.query.thread) || undefined] as const,
  async ([token, thread], previous) => {
    if (previous && previous[0] === token && previous[1] === thread) return
    if (previous) remember(previous[0], previous[1])
    closePanels()
    // Nothing may run to the end while the old place is looked for.
    returning = positions.has(`${token}/${thread ?? ''}`)
    atBottom.value = !returning
    await chat.open(token, thread)
    await nextTick()
    const returned = await returnTo(token, thread)
    if (chat.token !== token || chat.threadId !== thread) return
    returning = false
    if (!returned) {
      atBottom.value = true
      scrollToEnd()
    }
    await follow()
    void loadPinned()
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  remember(chat.token, chat.threadId)
  chat.close()
})

/** The first message that can be seen, and where it is. */
function visiblePlace(): Place | null {
  const top = scroller.value?.getBoundingClientRect().top ?? 0
  const row = [...(scroller.value?.querySelectorAll('.entry') ?? [])].find(
    (item) => item.getBoundingClientRect().bottom > top,
  )
  return row ? { id: Number(row.id.slice(8)), offset: row.getBoundingClientRect().top - top } : null
}
function moveTo({ id, offset }: Place): boolean {
  const [element, row] = [scroller.value, document.getElementById(`message-${id}`)]
  if (!element || !row) return false
  element.scrollTop += row.getBoundingClientRect().top - element.getBoundingClientRect().top - offset
  return true
}
function remember(token: string, thread?: number) {
  const key = `${token}/${thread ?? ''}`
  const place = visiblePlace()
  if (!place || (atBottom.value && chat.atLatest)) positions.delete(key)
  else positions.set(key, place)
}
/** New messages are more interesting than the place where somebody was. */
async function returnTo(token: string, thread?: number): Promise<boolean> {
  const position = positions.get(`${token}/${thread ?? ''}`)
  if (!position || chat.unreadFrom || chat.token !== token) return false
  try {
    await chat.jumpTo(position.id)
  } catch {
    return false
  }
  await nextTick()
  // The first time the heights of the messages above are only estimated.
  for (let round = 0; round < 5; round++) {
    if (chat.token !== token || !moveTo(position)) return false
    await new Promise((resolve) => requestAnimationFrame(resolve))
  }
  return true
}

/** The list keeps its place when it is the page before this one. */
function back() {
  if ((history.state as { back?: string } | null)?.back === router.resolve({ name: 'chats' }).fullPath)
    router.back()
  else void router.replace({ name: 'chats' })
}
closeWithBack(
  () => showInfo.value,
  () => (showInfo.value = false),
)
closeWithBack(
  () => searching.value,
  () => (searching.value = false),
)
closeWithBack(
  () => menu.value !== null,
  () => (menu.value = null),
)
closeWithBack(
  () => threads.value !== null,
  () => (threads.value = null),
)
closeWithBack(
  () => forwarding.value !== null,
  () => (forwarding.value = null),
)
closeWithBack(
  () => media.value !== null,
  () => (media.value = null),
)

function closePanels() {
  replyTo.value = editing.value = menu.value = found.value = threads.value = pinned.value = null
  searching.value = showInfo.value = false
  atBottom.value = true
}
async function loadPinned() {
  const id = room.value?.lastPinnedId
  if (!id || !capabilities.has('pinned-messages')) return
  const known = chat.messages.find((message) => message.id === id)
  const context = known
    ? []
    : await services()
        .api.context(chat.token, id, 1)
        .catch(() => [])
  pinned.value = known ?? context.find((message) => message.id === id) ?? null
}

// --- scrolling
function scrollToEnd() {
  if (scroller.value) scroller.value.scrollTop = scroller.value.scrollHeight
}
/** Messages and pictures get their height when they are drawn, and the keyboard of a phone takes some away. */
function keepEnd() {
  if (atBottom.value && chat.atLatest && !returning) scrollToEnd()
}
const resized = new ResizeObserver(() => {
  narrow.value = (root.value?.clientWidth ?? 0) <= 700
  keepEnd()
})
onMounted(() => {
  if (root.value) resized.observe(root.value)
  for (const element of [scroller.value, content.value]) if (element) resized.observe(element)
})
onBeforeUnmount(() => resized.disconnect())
const isAtEnd = ({ scrollHeight, scrollTop, clientHeight }: HTMLElement) =>
  scrollHeight - scrollTop - clientHeight < 80
let lastTop = 0
let lastHeight = 0
let lastTouched = 0
const touched = () => (lastTouched = Date.now())
async function onScroll() {
  const element = scroller.value
  if (!element || returning) return
  menu.value = null
  const { scrollTop, scrollHeight } = element
  // Messages get their real height when they are drawn, which moves everything as well.
  // Only a person who scrolls up leaves the end.
  const byHand = scrollHeight === lastHeight || Date.now() - lastTouched < 1000
  if (isAtEnd(element)) atBottom.value = true
  else if (scrollTop < lastTop && byHand) atBottom.value = false
  else keepEnd()
  lastTop = scrollTop
  lastHeight = scrollHeight
  if (scrollTop < 300) await older()
}
async function older() {
  if (!scroller.value || chat.loadingOlder || !chat.hasOlder || chat.loading) return
  let place: Place | null = null
  // Right before the older messages are drawn, because people go on scrolling until then.
  const stop = watch(
    () => chat.messages[0]?.id,
    () => (place = visiblePlace()),
  )
  await chat.loadOlder()
  await nextTick()
  stop()
  if (atBottom.value && chat.atLatest) scrollToEnd()
  else if (place) moveTo(place)
}
watch(
  () => [chat.messages.at(-1)?.id, chat.outbox.length],
  async () => {
    const stick = atBottom.value && chat.atLatest
    await nextTick()
    if (!stick) return
    chat.trim()
    await nextTick()
    scrollToEnd()
  },
)
async function jump(id: number) {
  await chat.jumpTo(id).catch((error) => ui.toast(errorText(error), 'error'))
  await nextTick()
  atBottom.value = false
  document.getElementById(`message-${id}`)?.scrollIntoView({ block: 'center' })
  if (scroller.value) atBottom.value = isAtEnd(scroller.value)
  highlighted.value = id
  setTimeout(() => (highlighted.value = 0), 2500)
}
function jumpFromInfo(id: number) {
  // On a small screen the information covers the messages.
  if (narrow.value) showInfo.value = false
  void jump(id)
}
/** From a link, the search or the list: to one message, or to the information. */
async function follow() {
  const { message, info, ...query } = route.query
  if (!message && !info) return
  if (info) showInfo.value = true
  await router.replace({ query })
  const id = Number(message)
  if (Number.isInteger(id) && id > 0) await jump(id)
}
watch(
  () => [route.query.message, route.query.info],
  () => {
    if (route.name === 'chat' && !chat.loading && chat.token === route.params.token) void follow()
  },
)
async function toLatest() {
  await chat.jumpToLatest().catch((error) => ui.toast(errorText(error), 'error'))
  await nextTick()
  atBottom.value = true
  scrollToEnd()
  void chat.markRead()
}

// --- message actions
function openMenu(message: ChatMessage, anchor: HTMLElement, kind: 'menu' | 'emoji') {
  const box = anchor.getBoundingClientRect()
  const upwards = box.top > innerHeight / 2
  menu.value = {
    message,
    kind,
    style: {
      position: 'fixed',
      left: `${Math.max(8, Math.min(box.left - 120, innerWidth - 330))}px`,
      ...(upwards ? { bottom: `${innerHeight - box.top + 4}px` } : { top: `${box.bottom + 4}px` }),
    },
  }
}
const isOwn = (message: ChatMessage) => message.actorType === 'users' && message.actorId === me
const actions = computed(() => {
  const message = menu.value?.message
  if (!message || !room.value) return []
  const own = isOwn(message)
  const writable = blocked.value === null
  const recent = message.timestamp > Date.now() / 1000 - 24 * 3600
  const canChange = own || (moderator.value && isGroup(room.value))
  const pinnedNow = room.value.lastPinnedId === message.id
  const list: [string, boolean, () => unknown, Component][] = [
    ['action.reply', writable && message.isReplyable, () => (replyTo.value = message), Reply],
    ['action.react', canReact.value, () => (menu.value = { ...menu.value!, kind: 'emoji' }), SmilePlus],
    [
      'action.openThread',
      Boolean(message.isThread && message.threadId && !chat.threadId),
      () => openThread(message.threadId!),
      MessagesSquare,
    ],
    ['action.copy', message.message !== '', () => navigator.clipboard.writeText(plainText(message)), Copy],
    ['action.forward', message.messageType === 'comment', () => (forwarding.value = message), Forward],
    [
      pinnedNow ? 'action.unpin' : 'action.pin',
      capabilities.has('pinned-messages') && (moderator.value || !isGroup(room.value)),
      () => pin(message, !pinnedNow),
      pinnedNow ? PinOff : Pin,
    ],
    [
      'action.edit',
      capabilities.has('edit-messages') &&
        writable &&
        canChange &&
        recent &&
        message.messageType === 'comment',
      () => (editing.value = message),
      Pencil,
    ],
    [
      'action.delete',
      capabilities.has('delete-messages') && writable && canChange,
      () => chat.remove(message),
      Trash2,
    ],
  ]
  return list.filter(([, allowed]) => allowed)
})
async function run(action: () => unknown) {
  const open = menu.value
  try {
    await action()
  } catch (error) {
    ui.toast(errorText(error), 'error')
  }
  if (menu.value === open) menu.value = null
}
async function pin(message: ChatMessage, on: boolean) {
  await services().api.setPinned(chat.token, message.id, on)
  pinned.value = on ? message : null
}
const react = (message: ChatMessage, emoji: string) => run(() => chat.react(message, emoji))
async function forwardTo(token: string) {
  const message = forwarding.value
  forwarding.value = null
  if (!message) return
  await run(() => chat.forward(message, token))
  void router.push({ name: 'chat', params: { token } })
}

// --- search, threads, calls
async function search() {
  if (term.value.trim().length < 2) return
  await run(async () => (found.value = await services().api.searchMessages(chat.token, term.value.trim())))
}
const openThread = (id: number) =>
  router.push({ name: 'chat', params: { token: chat.token }, query: { thread: id } })
const showThreads = () => run(async () => (threads.value = await services().api.threads(chat.token)))
const startCall = (video: boolean) => call.prepare(chat.token, video)
function onDrop(event: DragEvent) {
  dragging.value = false
  if (blocked.value === null) composer.value?.addFiles(event.dataTransfer?.files ?? [])
}
</script>

<template>
  <div
    ref="root"
    class="chat"
    @dragover.prevent="dragging = true"
    @dragleave.self="dragging = false"
    @drop.prevent="onDrop"
  >
    <div class="main">
      <header>
        <button class="icon-btn back" :aria-label="t('common.back')" data-testid="chat-back" @click="back">
          <ArrowLeft :size="22" />
        </button>
        <button v-if="room" class="title" @click="showInfo = !showInfo">
          <AvatarImage :room="room" :size="settings.avatar(38)" :status="room.status" />
          <span class="grow">
            <strong class="ellipsis block" data-testid="chat-title">{{ room.displayName }}</strong>
            <span class="small muted ellipsis block">{{
              typingText || (chat.threadId ? t('chat.thread') : room.statusMessage || room.description)
            }}</span>
          </span>
        </button>
        <template v-if="room">
          <button
            v-if="chat.threadId"
            class="btn"
            @click="router.push({ name: 'chat', params: { token: room.token } })"
          >
            {{ t('chat.allMessages') }}
          </button>
          <template v-if="canCall">
            <button
              class="icon-btn"
              :class="{ live: room.hasCall }"
              :aria-label="t(room.hasCall ? 'call.join' : 'call.audio')"
              data-testid="call-audio"
              @click="startCall(false)"
            >
              <Phone :size="20" />
            </button>
            <button
              v-if="features.videoCalls"
              class="icon-btn"
              :aria-label="t('call.video')"
              data-testid="call-video"
              @click="startCall(true)"
            >
              <Video :size="21" />
            </button>
          </template>
          <button
            v-if="capabilities.has('threads') && !chat.threadId"
            class="icon-btn wide"
            :aria-label="t('chat.threads')"
            @click="showThreads"
          >
            <MessagesSquare :size="20" />
          </button>
          <button
            class="icon-btn"
            :aria-label="t('chat.searchIn')"
            :aria-pressed="searching"
            @click="searching = !searching"
          >
            <Search :size="20" />
          </button>
          <button
            class="icon-btn wide"
            :aria-label="t('info.title')"
            :aria-pressed="showInfo"
            @click="showInfo = !showInfo"
          >
            <Info :size="20" />
          </button>
        </template>
      </header>

      <form v-if="searching" class="search" @submit.prevent="search">
        <input
          v-model="term"
          class="field"
          type="search"
          :placeholder="t('chat.searchIn')"
          :aria-label="t('chat.searchIn')"
        />
        <ul v-if="found" class="list results">
          <li v-if="!found.length" class="muted">{{ t('chat.noResults') }}</li>
          <li v-for="item in found" :key="item.id">
            <button type="button" class="item" @click="jump(item.id)">
              <span class="grow"
                ><strong class="ellipsis block">{{ item.title }}</strong
                ><span class="ellipsis block muted">{{ item.subline }}</span></span
              >
            </button>
          </li>
        </ul>
      </form>
      <button v-if="pinned" class="pinned small" @click="jump(pinned.id)">
        <Pin :size="15" /> <strong>{{ t('chat.pinned') }}:</strong>
        <span class="ellipsis grow">{{ previewText(pinned) }}</span>
      </button>
      <p v-if="chat.offline" class="offline small" role="status">{{ t('error.network') }}</p>

      <div
        ref="scroller"
        class="scroller"
        tabindex="-1"
        @scroll.passive="onScroll"
        @wheel.passive="touched"
        @touchmove.passive="touched"
        @pointerdown.passive="touched"
        @keydown="touched"
        @load.capture="keepEnd"
        @loadedmetadata.capture="keepEnd"
      >
        <div ref="content">
          <p v-if="chat.error" class="hint" role="alert">
            {{ errorText(chat.error) }}
            <button class="btn" @click="chat.open(String(route.params.token), chat.threadId)">
              {{ t('common.retry') }}
            </button>
          </p>
          <p v-else-if="chat.loading || chat.loadingOlder" class="hint muted">{{ t('common.loading') }}</p>
          <button v-else-if="chat.hasOlder" class="btn older" @click="older">
            {{ t('chat.loadOlder') }}
          </button>

          <div v-for="row in rows" :id="`message-${row.message.id}`" :key="row.message.id" class="entry">
            <p v-if="row.day" class="day small">
              <span>{{ formatDay(row.message.timestamp) }}</span>
            </p>
            <p v-if="row.unread" class="unread small">{{ t('chat.newMessages') }}</p>
            <MessageItem
              :message="row.message"
              :grouped="row.grouped"
              :show-author="room ? isGroup(room) : false"
              :read="row.message.id <= chat.lastCommonRead"
              :can-react="canReact"
              :highlighted="highlighted === row.message.id"
              :in-thread="chat.threadId !== undefined"
              @menu="(message, anchor) => openMenu(message, anchor, 'menu')"
              @picker="(message, anchor) => openMenu(message, anchor, 'emoji')"
              @react="react"
              @jump="jump"
              @thread="openThread"
              @media="media = $event"
            />
          </div>

          <div v-for="item in chat.outbox" :key="item.referenceId" class="pending" data-testid="outbox">
            <div class="text">{{ item.text }}</div>
            <div class="small muted">
              {{ formatTime(item.timestamp) }} ·
              {{
                t(
                  item.state === 'sending'
                    ? 'chat.sending'
                    : item.state === 'failed'
                      ? 'chat.failed'
                      : 'chat.unconfirmed',
                )
              }}
              <template v-if="item.state !== 'sending'">
                <button class="link" @click="chat.deliver(item)">{{ t('common.retry') }}</button>
                <button class="link" @click="chat.discard(item.referenceId)">{{ t('common.delete') }}</button>
              </template>
            </div>
          </div>
          <div v-for="item in chat.uploads" :key="item.id" class="pending">
            <span class="row">
              <span class="grow ellipsis">{{ t('upload.progress', { name: item.name }) }}</span>
              <button class="icon-btn" :aria-label="t('common.cancel')" @click="item.abort.abort()">
                <X :size="16" />
              </button>
            </span>
            <progress :value="item.progress" max="1" />
          </div>
        </div>
      </div>
      <div class="above">
        <button
          v-if="!atBottom || !chat.atLatest"
          class="icon-btn latest"
          :aria-label="t('chat.toBottom')"
          data-testid="to-bottom"
          @click="toLatest"
        >
          <ArrowDown :size="20" />
        </button>
      </div>

      <p v-if="blocked" class="blocked muted">{{ blocked }}</p>
      <ChatComposer
        v-else-if="room"
        ref="composer"
        :reply-to="replyTo"
        :editing="editing"
        @done="((replyTo = null), (editing = null))"
      />
      <div v-if="dragging" class="drop">{{ t('chat.dropFiles') }}</div>
    </div>

    <RoomInfo
      v-if="showInfo && room"
      :room="room"
      :narrow="narrow"
      @close="showInfo = false"
      @threads="showThreads"
      @jump="jumpFromInfo"
      @media="(file) => (media = file)"
    />

    <div
      v-if="menu"
      class="backdrop"
      @click="menu = null"
      @contextmenu.prevent="menu = null"
      @keydown.esc="menu = null"
    >
      <div v-focus-inside class="menu sheet" :style="menu.style" @click.stop>
        <EmojiPicker v-if="menu.kind === 'emoji'" quick @pick="react(menu.message, $event)" />
        <template v-else>
          <button v-for="[label, , action, icon] in actions" :key="label" @click="run(action)">
            <component :is="icon" :size="18" aria-hidden="true" /> {{ t(label) }}
          </button>
        </template>
      </div>
    </div>
    <div v-if="threads" class="overlay" @click.self="threads = null" @keydown.esc="threads = null">
      <div v-focus-inside class="dialog" role="dialog" aria-modal="true" :aria-label="t('chat.threads')">
        <h2>{{ t('chat.threads') }}</h2>
        <p v-if="!threads.length" class="muted">{{ t('chat.noResults') }}</p>
        <button
          v-for="item in threads"
          :key="item.thread.id"
          class="item"
          @click="openThread(item.thread.id)"
        >
          <span class="grow ellipsis">{{ item.thread.title }}</span>
          <span class="small muted">{{ t('chat.replies', { count: item.thread.numReplies }) }}</span>
        </button>
        <button class="btn" @click="threads = null">{{ t('common.close') }}</button>
      </div>
    </div>
    <RoomPicker
      v-if="forwarding"
      :title="t('action.forwardTo')"
      @pick="forwardTo"
      @close="forwarding = null"
    />
    <MediaViewer v-if="media" :file="media" @close="media = null" />
  </div>
</template>

<style scoped>
.chat {
  position: relative;
  display: flex;
  height: 100%;
}
.main {
  position: relative;
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}
header {
  display: flex;
  align-items: center;
  gap: 2px;
  min-height: calc(57px + env(safe-area-inset-top));
  padding: calc(6px + env(safe-area-inset-top)) 8px 6px;
  background: var(--surface);
  border-bottom: 1px solid var(--line);
}
.title {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 10px;
  min-width: 0;
  min-height: 46px;
  padding: 0 8px;
  text-align: start;
}
.live {
  color: var(--ok);
}
.block {
  display: block;
}
.back {
  display: none;
}
.scroller {
  flex: 1;
  padding: 8px 14px;
  overflow-y: auto;
  overscroll-behavior: contain;
  /* Scroll position is kept by hand, Safari has no scroll anchoring. */
  overflow-anchor: none;
}
/* The pattern belongs to the window, so scrolling does not paint it again. */
:root[data-wallpaper='dots'] .scroller {
  background: radial-gradient(
      circle,
      color-mix(in srgb, var(--text) 11%, transparent) 1.3px,
      transparent 1.6px
    )
    0 0 / 22px 22px;
}
:root[data-wallpaper='waves'] .scroller {
  background: repeating-radial-gradient(
    circle at 0 100%,
    transparent 0 25px,
    color-mix(in srgb, var(--text) 6%, transparent) 26px 27px,
    transparent 28px 52px
  );
}
:root[data-wallpaper='glow'] .scroller {
  background:
    radial-gradient(120% 70% at 100% 0, color-mix(in srgb, var(--accent) 16%, transparent), transparent),
    radial-gradient(120% 70% at 0 100%, color-mix(in srgb, var(--accent-2) 12%, transparent), transparent);
}
/* Entries off screen are neither laid out nor painted. */
.entry {
  content-visibility: auto;
  contain-intrinsic-size: auto 64px;
}
.day {
  margin: 14px 0 6px;
  text-align: center;
  color: var(--muted);
}
.day span {
  padding: 3px 12px;
  border-radius: 12px;
  background: var(--surface);
}
.unread {
  margin: 12px 0;
  text-align: center;
  color: var(--link);
  border-bottom: 1px solid var(--accent);
}
.hint {
  display: grid;
  justify-items: center;
  gap: 12px;
  padding: 16px;
}
.older {
  display: block;
  margin: 8px auto;
}
.pending {
  width: fit-content;
  max-width: min(75%, 620px);
  margin: 8px 0 0 auto;
  padding: 8px 12px;
  --muted: var(--own-muted);
  --link: var(--own-link);
  border-radius: var(--bubble-radius);
  border-end-end-radius: var(--bubble-corner);
  color: var(--own-text);
  background: var(--own);
}
.pending .text {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.link {
  min-height: 32px;
  padding: 0 6px;
  color: var(--link);
  text-decoration: underline;
}
progress {
  width: 100%;
  accent-color: var(--accent);
}
.above {
  position: relative;
}
.latest {
  position: absolute;
  z-index: 1;
  inset-inline-end: 18px;
  bottom: 12px;
  border-radius: 50%;
  background: var(--surface);
  box-shadow: 0 4px 16px rgb(0 0 0 / 25%);
}
.blocked {
  padding: 16px 16px calc(16px + env(safe-area-inset-bottom));
  text-align: center;
  background: var(--surface);
}
.offline {
  padding: 4px;
  text-align: center;
  background: var(--danger);
  color: var(--surface);
}
.pinned {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 40px;
  padding: 0 14px;
  border-radius: 0;
  text-align: start;
  background: var(--surface-2);
}
.search {
  padding: 8px;
  background: var(--surface);
}
.results {
  max-height: 40vh;
  overflow-y: auto;
  padding: 8px 0;
}
.backdrop {
  position: fixed;
  inset: 0;
  z-index: 30;
}
.drop {
  position: absolute;
  inset: 12px;
  display: grid;
  place-items: center;
  pointer-events: none;
  border: 2px dashed var(--accent);
  border-radius: 18px;
  background: color-mix(in srgb, var(--surface) 85%, transparent);
}
@media (max-width: 767px) {
  .back {
    display: inline-grid;
  }
  .wide {
    display: none;
  }
}
</style>
