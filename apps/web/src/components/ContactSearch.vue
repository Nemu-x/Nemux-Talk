<script setup lang="ts">
import type { ContactSuggestion } from '@nemux/shared'
import { onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { t } from '../i18n'
import { errorText } from '../lib/errors'
import { services } from '../lib/services'
import AvatarImage from './AvatarImage.vue'

const props = withDefaults(defineProps<{ token?: string; selected?: string[] }>(), {
  token: 'new',
  selected: () => [],
})
const emit = defineEmits<{ pick: [contact: ContactSuggestion]; query: [text: string] }>()
const query = ref('')
const results = shallowRef<ContactSuggestion[]>([])
const state = ref<'idle' | 'loading' | 'done'>('idle')
const error = shallowRef<unknown>(null)
let timer: ReturnType<typeof setTimeout> | undefined
let controller = new AbortController()

watch(query, (value) => {
  clearTimeout(timer)
  controller.abort()
  emit('query', value)
  const term = value.trim()
  // The directory is never listed without a search term.
  if (term.length < 2) {
    results.value = []
    state.value = 'idle'
    return
  }
  state.value = 'loading'
  timer = setTimeout(async () => {
    controller = new AbortController()
    const { signal } = controller
    try {
      const found = await services().api.searchContacts(term, props.token, signal)
      if (signal.aborted) return
      results.value = found.filter((item) => item.id !== services().user.id)
      error.value = null
    } catch (reason) {
      if (signal.aborted) return
      error.value = reason
    }
    state.value = 'done'
  }, 300)
})
onBeforeUnmount(() => {
  clearTimeout(timer)
  controller.abort()
})
const status = (item: ContactSuggestion) => (item.status ? item.status.status : undefined)
</script>

<template>
  <div>
    <input
      v-model="query"
      class="field"
      type="search"
      :placeholder="t('contacts.find')"
      :aria-label="t('contacts.find')"
    />
    <p v-if="error" class="note" role="alert">{{ errorText(error) }}</p>
    <p v-else-if="state === 'idle'" class="note muted small">{{ t('contacts.hint') }}</p>
    <p v-else-if="state === 'loading'" class="note muted">{{ t('common.loading') }}</p>
    <p v-else-if="!results.length" class="note muted">{{ t('contacts.empty') }}</p>
    <ul class="list">
      <li v-for="item in results" :key="`${item.source}:${item.id}`">
        <button
          class="item"
          :aria-pressed="selected.includes(item.id)"
          data-testid="contact"
          @click="emit('pick', item)"
        >
          <AvatarImage :user-id="item.id" :name="item.label" :size="40" :status="status(item)" />
          <span class="grow">
            <span class="ellipsis block">{{ item.label }}</span>
            <span v-if="item.status && item.status.message" class="small muted ellipsis block">{{
              item.status.message
            }}</span>
          </span>
          <slot name="action" :contact="item" />
        </button>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.note {
  padding: 12px 4px;
}
.block {
  display: block;
}
.item[aria-pressed='true'] {
  background: var(--own);
}
</style>
