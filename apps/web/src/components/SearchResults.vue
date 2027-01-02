<script setup lang="ts">
import type { ContactSuggestion, FoundMessage } from '@nemux/shared'
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { formatListTime, t } from '../i18n'
import { errorText } from '../lib/errors'
import { readableName } from '../lib/people'
import { services } from '../lib/services'
import { useCreate } from '../stores/create'
import { filterRooms, useRooms } from '../stores/rooms'
import AvatarImage from './AvatarImage.vue'

const props = defineProps<{ query: string }>()
const emit = defineEmits<{ done: [] }>()
const { api, capabilities, user } = services()
const rooms = useRooms()
const create = useCreate()
const router = useRouter()
const all = ref(false)
const matching = computed(() => {
  const found = filterRooms(rooms.sorted, 'all', props.query)
  return all.value ? found.slice(0, 200) : found.slice(0, 8)
})
const count = computed(() => filterRooms(rooms.sorted, 'all', props.query).length)
const people = shallowRef<ContactSuggestion[]>([])
const messages = shallowRef<FoundMessage[]>([])
const cursor = ref('')
const busy = ref(false)
const error = shallowRef<unknown>(null)
let timer: ReturnType<typeof setTimeout> | undefined
let controller = new AbortController()

async function load(term: string) {
  controller = new AbortController()
  const { signal } = controller
  const [found, texts] = await Promise.allSettled([
    api.searchContacts(term, 'new', signal),
    capabilities.has('unified-search')
      ? api.searchAllMessages(term, undefined, signal)
      : Promise.resolve({ messages: [], cursor: '' }),
  ])
  if (signal.aborted) return
  if (found.status === 'fulfilled')
    // Who has a conversation already is in the list above.
    people.value = found.value
      .filter((item) => item.id && item.id !== user.id && !rooms.findOneToOne(item.id))
      .slice(0, 6)
  if (texts.status === 'fulfilled') {
    messages.value = texts.value.messages
    cursor.value = texts.value.cursor
  }
  error.value = [found, texts].find((item) => item.status === 'rejected')?.reason ?? null
  busy.value = false
}
watch(
  () => props.query,
  (term) => {
    clearTimeout(timer)
    controller.abort()
    people.value = []
    messages.value = []
    cursor.value = ''
    error.value = null
    all.value = false
    busy.value = term.length >= 2
    if (busy.value) timer = setTimeout(() => void load(term), 350)
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  clearTimeout(timer)
  controller.abort()
})
async function more() {
  const { signal } = controller
  try {
    const next = await api.searchAllMessages(props.query, cursor.value, signal)
    if (signal.aborted) return
    messages.value = [...messages.value, ...next.messages]
    cursor.value = next.cursor
  } catch (reason) {
    if (!signal.aborted) error.value = reason
  }
}
function openRoom(token: string) {
  void router.push({ name: 'chat', params: { token } })
  emit('done')
}
/** The search stays, because the first hit is often not the right one. */
const openMessage = (item: FoundMessage) =>
  router.push({
    name: 'chat',
    params: { token: item.token },
    query: { message: item.id, thread: item.threadId },
  })
async function talk(person: ContactSuggestion) {
  await create.talkTo(person)
  emit('done')
}
</script>

<template>
  <div class="results" data-testid="search-results">
    <template v-if="matching.length">
      <h2>{{ t('contacts.conversations') }}</h2>
      <ul class="list">
        <li v-for="room in matching" :key="room.token">
          <button class="item" data-testid="room" @click="openRoom(room.token)">
            <AvatarImage :room="room" :size="38" :status="room.status" />
            <span class="ellipsis">{{ room.displayName }}</span>
          </button>
        </li>
      </ul>
      <button v-if="!all && count > matching.length" class="item more" @click="all = true">
        {{ t('search.allRooms', { count }) }}
      </button>
    </template>
    <template v-if="people.length">
      <h2>{{ t('search.people') }}</h2>
      <ul class="list">
        <li v-for="person in people" :key="person.id">
          <button class="item" @click="talk(person)">
            <AvatarImage :user-id="person.id" :name="person.label" :size="38" />
            <span class="ellipsis">{{ readableName(person.label) }}</span>
          </button>
        </li>
      </ul>
    </template>
    <template v-if="messages.length">
      <h2>{{ t('search.messages') }}</h2>
      <ul class="list">
        <li v-for="item in messages" :key="item.id">
          <button class="item" data-testid="found-message" @click="openMessage(item)">
            <span class="grow">
              <span class="row">
                <strong class="ellipsis grow">{{ item.title }}</strong>
                <time class="small muted">{{ formatListTime(item.timestamp) }}</time>
              </span>
              <span class="two muted">{{ item.subline }}</span>
            </span>
          </button>
        </li>
      </ul>
      <button v-if="cursor" class="item more" @click="more">{{ t('search.more') }}</button>
    </template>
    <p v-if="error" class="note" role="alert">{{ errorText(error) }}</p>
    <p v-else-if="busy" class="note muted" role="status">{{ t('common.loading') }}</p>
    <p v-else-if="!matching.length && !people.length && !messages.length" class="note muted" role="status">
      {{ t('chat.noResults') }}
    </p>
  </div>
</template>

<style scoped>
.results {
  flex: 1;
  padding: 0 6px 24px;
  overflow-y: auto;
  overscroll-behavior: contain;
}
h2 {
  padding: 14px 10px 4px;
  font-size: 0.85em;
  color: var(--muted);
}
.more {
  min-height: 44px;
  color: var(--link);
}
.two {
  display: -webkit-box;
  overflow: hidden;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.note {
  padding: 24px 16px;
  text-align: center;
}
</style>
