<script setup lang="ts">
import { Check, Mail, Users } from '@lucide/vue'
import { type ContactSuggestion, ShareType } from '@nemux/shared'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { t } from '../i18n'
import { errorText } from '../lib/errors'
import { kindOf, readableName, recentPeople } from '../lib/people'
import { services } from '../lib/services'
import { personKey } from '../stores/create'
import { useRooms } from '../stores/rooms'
import AvatarImage from './AvatarImage.vue'

const props = withDefaults(
  defineProps<{
    token?: string
    /** Keys of the chosen ones. With them every row is a checkbox. */
    selected?: string[] | null
    /** Also groups, teams and e-mail addresses, when the server offers them. */
    everything?: boolean
    autofocus?: boolean
    placeholder?: string
  }>(),
  { token: 'new', selected: null, everything: false, autofocus: false, placeholder: '' },
)
const emit = defineEmits<{ pick: [contact: ContactSuggestion]; query: [text: string] }>()
const { api, capabilities, user } = services()
const rooms = useRooms()
const query = ref('')
const input = useTemplateRef<HTMLInputElement>('input')
const results = shallowRef<ContactSuggestion[]>([])
const state = ref<'idle' | 'loading' | 'done'>('idle')
const error = shallowRef<unknown>(null)
let timer: ReturnType<typeof setTimeout> | undefined
let controller = new AbortController()

const types = computed(() => {
  const list: number[] = [ShareType.User]
  if (!props.everything) return list
  if (capabilities.has('invite-groups-and-mails')) list.push(ShareType.Group, ShareType.Email)
  if (capabilities.has('circles-support')) list.push(ShareType.Team)
  return list
})

async function search(term: string) {
  controller = new AbortController()
  const { signal } = controller
  try {
    const found = await api.searchContacts(term, props.token, signal, types.value)
    if (signal.aborted) return
    results.value = found.filter((item) => item.id && (item.source !== 'users' || item.id !== user.id))
    error.value = null
  } catch (reason) {
    if (signal.aborted) return
    error.value = reason
  }
  state.value = 'done'
}
watch(query, (value) => {
  clearTimeout(timer)
  controller.abort()
  emit('query', value)
  const term = value.trim()
  error.value = null
  // The directory is never listed without a search term.
  if (term.length < 2) {
    results.value = []
    state.value = 'idle'
    return
  }
  state.value = 'loading'
  timer = setTimeout(() => void search(term), 300)
})
// On a phone the keyboard would cover the people that are there already.
onMounted(() => {
  if (props.autofocus && matchMedia('(hover: hover)').matches) input.value?.focus()
})
onBeforeUnmount(() => {
  clearTimeout(timer)
  controller.abort()
})
const recent = computed(() => recentPeople(rooms.sorted).slice(0, 20))
const shown = computed(() => (state.value === 'idle' ? recent.value : results.value))
const isOn = (item: ContactSuggestion) => props.selected?.includes(personKey(item)) ?? false
const status = (item: ContactSuggestion) => (item.status ? item.status.status : undefined)
const note = (item: ContactSuggestion) =>
  kindOf(item) || (item.status && item.status.message ? item.status.message : '')
</script>

<template>
  <div>
    <input
      ref="input"
      v-model="query"
      class="field"
      type="search"
      :placeholder="placeholder || t('contacts.find')"
      :aria-label="placeholder || t('contacts.find')"
      data-testid="people-search"
    />
    <p v-if="error" class="note row" role="alert">
      <span class="grow">{{ errorText(error) }}</span>
      <button type="button" class="btn" @click="search(query.trim())">{{ t('common.retry') }}</button>
    </p>
    <ul v-else-if="state === 'loading'" class="list" :aria-label="t('common.loading')">
      <li v-for="index in 4" :key="index" class="item">
        <span class="skeleton round" /><span class="skeleton grow" />
      </li>
    </ul>
    <p v-else-if="state === 'done' && !results.length" class="note muted" role="status">
      {{ t('contacts.empty') }}
    </p>
    <p v-else-if="state === 'idle' && !recent.length" class="note muted small">{{ t('contacts.hint') }}</p>
    <h3 v-else-if="state === 'idle'" class="section">{{ t('people.recent') }}</h3>
    <ul v-if="state !== 'loading'" class="list">
      <li v-for="item in shown" :key="personKey(item)" class="person">
        <button
          type="button"
          class="item"
          :role="selected ? 'checkbox' : undefined"
          :aria-checked="selected ? isOn(item) : undefined"
          data-testid="contact"
          @click="emit('pick', { ...item, label: readableName(item.label) })"
        >
          <span v-if="item.source !== 'users'" class="kind">
            <component :is="item.source === 'emails' ? Mail : Users" :size="19" aria-hidden="true" />
          </span>
          <AvatarImage v-else :user-id="item.id" :name="item.label" :size="40" :status="status(item)" />
          <span class="grow">
            <span class="ellipsis block">{{ readableName(item.label) }}</span>
            <span v-if="note(item)" class="small muted ellipsis block">{{ note(item) }}</span>
          </span>
          <span v-if="selected" class="tick" :class="{ on: isOn(item) }">
            <Check v-if="isOn(item)" :size="16" aria-hidden="true" />
          </span>
        </button>
        <slot name="action" :contact="item" />
      </li>
    </ul>
  </div>
</template>

<style scoped>
.note {
  padding: 12px 4px;
}
.section {
  padding: 14px 12px 4px;
  font-size: 0.85em;
  color: var(--muted);
}
.person {
  display: flex;
  align-items: center;
}
.person .item {
  min-width: 0;
}
.kind {
  display: grid;
  place-items: center;
  flex: none;
  width: 40px;
  height: 40px;
  border-radius: 12px;
  background: var(--surface-2);
}
</style>
