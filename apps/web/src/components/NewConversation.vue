<script setup lang="ts">
import { ArrowLeft, CalendarDays, ChevronDown, Compass, Globe, NotebookPen, Users, X } from '@lucide/vue'
import type { ContactSuggestion, Room } from '@nemux/shared'
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { t } from '../i18n'
import { closeWithBack } from '../lib/back'
import { errorText } from '../lib/errors'
import { vFocusInside } from '../lib/focus'
import { services } from '../lib/services'
import { personKey, suggestedName, useCreate } from '../stores/create'
import { useRooms } from '../stores/rooms'
import AccessChoice from './AccessChoice.vue'
import AvatarImage from './AvatarImage.vue'
import ContactSearch from './ContactSearch.vue'
import MeetingForm from './MeetingForm.vue'
import PictureField from './PictureField.vue'

const create = useCreate()
const rooms = useRooms()
const { api, capabilities } = services()
const canCreate = capabilities.config('conversations', 'can-create', true)
const canList = capabilities.has('listable-rooms')
const passwordNeeded = capabilities.config('conversations', 'force-passwords', false)

closeWithBack(() => create.step !== null, create.close)
// "Back" goes one step back, so that nothing that was typed is lost.
closeWithBack(
  () => create.step !== null && create.step !== 'start' && !create.from,
  () => (create.step = 'start'),
)
closeWithBack(
  () => create.step === 'details',
  () => (create.step = 'people'),
)

const name = ref('')
const description = ref('')
const password = ref('')
const more = ref(false)
const picture = shallowRef<Blob | null>(null)
const emoji = ref('')
const color = ref('2f6bff')
const placeholder = computed(() => suggestedName(create.members) || t('contacts.groupName'))
const ready = computed(
  () =>
    (name.value.trim() !== '' || create.members.length > 0) &&
    (!passwordNeeded || create.access !== 'link' || password.value !== ''),
)
const wantsPassword = computed(
  () => create.access === 'link' && capabilities.has('conversation-creation-password'),
)
const title = computed(() => {
  if (create.step === 'start') return t('create.title')
  if (create.step === 'find') return t('create.find')
  if (create.step === 'meeting') return t('create.meeting')
  return create.step === 'people' ? t('create.who') : t('create.details')
})
function begin(access: 'closed' | 'link') {
  create.access = access
  more.value = access !== 'closed'
  create.step = 'people'
}
async function finish() {
  const room = await create.createGroup({
    name: name.value,
    description: description.value,
    password: wantsPassword.value ? password.value : '',
    picture: picture.value,
    emoji: emoji.value,
    avatarColor: color.value,
  })
  if (room) create.show(room)
}
const note = () => create.guarded(async () => create.show(await api.noteToSelf()))

// --- open conversations
const term = ref('')
const listed = shallowRef<Room[] | null>(null)
const problem = shallowRef<unknown>(null)
let timer: ReturnType<typeof setTimeout> | undefined
let controller = new AbortController()
async function look() {
  controller.abort()
  controller = new AbortController()
  const { signal } = controller
  try {
    const found = await api.listedRooms(term.value.trim(), signal)
    if (signal.aborted) return
    listed.value = found.filter((room) => !rooms.byToken.has(room.token))
    problem.value = null
  } catch (error) {
    if (!signal.aborted) problem.value = error
  }
}
watch(
  () => create.step === 'find',
  (open) => open && void look(),
  { immediate: true },
)
watch(term, () => {
  clearTimeout(timer)
  timer = setTimeout(() => void look(), 300)
})
onBeforeUnmount(() => {
  clearTimeout(timer)
  controller.abort()
})
/** Only this click makes somebody a participant. Looking at the list does not. */
const join = (room: Room) => create.guarded(async () => create.show(await api.joinRoom(room.token)))
const pick = (person: ContactSuggestion) => void create.talkTo(person)
</script>

<template>
  <div class="overlay full" @click.self="create.close" @keydown.esc="create.close">
    <div
      v-focus-inside
      class="dialog flow"
      role="dialog"
      aria-modal="true"
      :aria-label="title"
      data-testid="create"
    >
      <header class="row">
        <button
          v-if="create.step !== 'start' && !create.from"
          class="icon-btn"
          :aria-label="t('common.back')"
          @click="create.step = create.step === 'details' ? 'people' : 'start'"
        >
          <ArrowLeft :size="20" />
        </button>
        <h2 class="grow">{{ title }}</h2>
        <button class="icon-btn" :aria-label="t('common.close')" @click="create.close">
          <X :size="20" />
        </button>
      </header>

      <template v-if="create.step === 'start'">
        <div class="scroll">
          <div class="ways">
            <button v-if="canCreate" class="btn" data-testid="new-group" @click="begin('closed')">
              <Users :size="19" aria-hidden="true" /> {{ t('create.group') }}
            </button>
            <button v-if="canCreate" class="btn" data-testid="new-open" @click="begin('link')">
              <Globe :size="19" aria-hidden="true" /> {{ t('create.open') }}
            </button>
            <button v-if="canCreate" class="btn" data-testid="new-meeting" @click="create.step = 'meeting'">
              <CalendarDays :size="19" aria-hidden="true" /> {{ t('create.meeting') }}
            </button>
            <button v-if="canList" class="btn" data-testid="find-open" @click="create.step = 'find'">
              <Compass :size="19" aria-hidden="true" /> {{ t('create.find') }}
            </button>
            <button v-if="capabilities.has('note-to-self')" class="btn" @click="note">
              <NotebookPen :size="19" aria-hidden="true" /> {{ t('chats.noteToSelf') }}
            </button>
          </div>
          <ContactSearch autofocus @pick="pick" />
        </div>
      </template>

      <template v-else-if="create.step === 'people'">
        <div class="scroll">
          <div v-if="create.members.length" class="chips" data-testid="chosen">
            <button
              v-for="person in create.members"
              :key="personKey(person)"
              class="chip"
              :aria-label="t('create.without', { name: person.label })"
              @click="create.toggle(person)"
            >
              <span class="ellipsis">{{ person.label }}</span> <X :size="14" aria-hidden="true" />
            </button>
          </div>
          <ContactSearch
            autofocus
            everything
            :placeholder="t('create.whoHint')"
            :selected="create.members.map(personKey)"
            @pick="create.toggle"
          />
        </div>
        <footer class="row">
          <button class="btn primary grow" data-testid="create-next" @click="create.step = 'details'">
            {{
              create.members.length
                ? t('create.next', { count: create.members.length })
                : t('create.nextEmpty')
            }}
          </button>
        </footer>
      </template>

      <form v-else-if="create.step === 'details'" class="inner" @submit.prevent="finish">
        <div class="scroll">
          <div class="row identity">
            <PictureField v-model:picture="picture" v-model:emoji="emoji" v-model:color="color" />
            <input
              v-model="name"
              class="field grow"
              maxlength="255"
              :placeholder="placeholder"
              :aria-label="t('contacts.groupName')"
              data-testid="group-name"
            />
          </div>
          <div v-if="create.members.length" class="chips">
            <span v-for="person in create.members" :key="personKey(person)" class="chip">{{
              person.label
            }}</span>
          </div>
          <p v-if="create.from" class="small muted">{{ t('create.fromDirect') }}</p>
          <button
            type="button"
            class="item"
            :aria-expanded="more"
            data-testid="create-more"
            @click="more = !more"
          >
            <ChevronDown :size="18" :class="{ turned: more }" aria-hidden="true" />
            <strong class="grow">{{ t('create.more') }}</strong>
            <span class="small muted">{{ t(`access.${create.access}`) }}</span>
          </button>
          <template v-if="more">
            <textarea
              v-model="description"
              class="field"
              rows="3"
              maxlength="2000"
              :placeholder="t('create.description')"
              :aria-label="t('create.description')"
            />
            <AccessChoice v-model="create.access" />
            <input
              v-if="wantsPassword"
              v-model="password"
              class="field"
              type="password"
              autocomplete="new-password"
              :required="passwordNeeded"
              :placeholder="t(passwordNeeded ? 'create.password' : 'create.passwordOptional')"
              :aria-label="t('create.password')"
            />
          </template>
        </div>
        <footer class="row">
          <button class="btn primary grow" :disabled="create.busy || !ready" data-testid="create-group">
            {{ t('create.submit') }}
          </button>
        </footer>
      </form>

      <MeetingForm v-else-if="create.step === 'meeting'" />

      <div v-else class="scroll">
        <input
          v-model="term"
          class="field"
          type="search"
          :placeholder="t('create.findHint')"
          :aria-label="t('create.findHint')"
        />
        <p v-if="problem" role="alert">{{ errorText(problem) }}</p>
        <p v-else-if="!listed" class="muted">{{ t('common.loading') }}</p>
        <p v-else-if="!listed.length" class="muted">{{ t('create.noneOpen') }}</p>
        <ul class="list">
          <li v-for="room in listed ?? []" :key="room.token" class="item">
            <AvatarImage :room="room" :size="40" />
            <span class="grow">
              <strong class="ellipsis block">{{ room.displayName }}</strong>
              <span class="small muted ellipsis block">{{ room.description }}</span>
            </span>
            <button class="btn" :disabled="create.busy" data-testid="join-open" @click="join(room)">
              {{ t('create.join') }}
            </button>
          </li>
        </ul>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ways {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: 8px;
  margin-bottom: 4px;
}
.ways .btn {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 12px;
  text-align: start;
}
.identity {
  flex-wrap: wrap;
}
.identity .field {
  width: auto;
}
.turned {
  rotate: 180deg;
}
</style>
