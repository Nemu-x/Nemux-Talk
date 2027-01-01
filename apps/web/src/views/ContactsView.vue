<script setup lang="ts">
import { MessageCircle } from '@lucide/vue'
import type { ContactSuggestion, Room } from '@nemux/shared'
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import AvatarImage from '../components/AvatarImage.vue'
import ContactSearch from '../components/ContactSearch.vue'
import { t } from '../i18n'
import { errorText } from '../lib/errors'
import { services } from '../lib/services'
import { filterRooms, useRooms } from '../stores/rooms'
import { useUi } from '../stores/ui'

const { api, capabilities } = services()
const rooms = useRooms()
const ui = useUi()
const router = useRouter()
const grouping = ref(false)
const name = ref('')
const isPublic = ref(false)
const members = ref<ContactSuggestion[]>([])
const busy = ref(false)
const query = ref('')
const canCreate = capabilities.config('conversations', 'can-create', true)
const matching = computed(() =>
  query.value.trim().length < 2 ? [] : filterRooms(rooms.sorted, 'all', query.value).slice(0, 10),
)

async function guarded(action: () => Promise<Room | undefined>) {
  if (busy.value) return
  busy.value = true
  try {
    const room = await action()
    if (!room) return
    rooms.upsert(room)
    void router.push({ name: 'chat', params: { token: room.token } })
  } catch (error) {
    ui.toast(errorText(error), 'error')
  } finally {
    busy.value = false
  }
}
function pick(contact: ContactSuggestion) {
  if (!grouping.value) {
    void guarded(async () => rooms.findOneToOne(contact.id) ?? (await api.createOneToOne(contact.id)))
    return
  }
  members.value = members.value.some((item) => item.id === contact.id)
    ? members.value.filter((item) => item.id !== contact.id)
    : [...members.value, contact]
}
const createGroup = () =>
  guarded(async () => {
    const room = await api.createGroup(name.value.trim(), isPublic.value)
    const failed: string[] = []
    for (const member of members.value) {
      await api
        .addParticipant(room.token, member.id, member.source || 'users')
        .catch(() => failed.push(member.label))
    }
    if (failed.length) ui.toast(t('contacts.partial', { names: failed.join(', ') }), 'error')
    return room
  })
</script>

<template>
  <div class="page">
    <div class="row head">
      <h1 class="grow">{{ t('nav.contacts') }}</h1>
      <button
        v-if="canCreate"
        class="btn"
        :aria-pressed="grouping"
        data-testid="new-group"
        @click="grouping = !grouping"
      >
        {{ grouping ? t('common.cancel') : t('contacts.newGroup') }}
      </button>
      <button v-if="capabilities.has('note-to-self')" class="btn" @click="guarded(() => api.noteToSelf())">
        {{ t('chats.noteToSelf') }}
      </button>
    </div>
    <form v-if="grouping" class="group" @submit.prevent="createGroup">
      <input
        v-model="name"
        class="field"
        required
        maxlength="255"
        :placeholder="t('contacts.groupName')"
        :aria-label="t('contacts.groupName')"
      />
      <label class="row"><input v-model="isPublic" type="checkbox" /> {{ t('contacts.public') }}</label>
      <p class="muted">
        {{ t('contacts.selected', { count: members.length })
        }}<template v-if="members.length">: {{ members.map((item) => item.label).join(', ') }}</template>
      </p>
      <button class="btn primary" :disabled="busy || !name.trim()">{{ t('contacts.create') }}</button>
    </form>
    <ContactSearch
      :selected="grouping ? members.map((item) => item.id) : []"
      @pick="pick"
      @query="query = $event"
    >
      <template #action
        ><MessageCircle v-if="!grouping" :size="19" class="muted" aria-hidden="true"
      /></template>
    </ContactSearch>
    <template v-if="matching.length && !grouping">
      <h2>{{ t('contacts.conversations') }}</h2>
      <ul class="list">
        <li v-for="room in matching" :key="room.token">
          <button class="item" @click="router.push({ name: 'chat', params: { token: room.token } })">
            <AvatarImage :room="room" :size="40" /><span class="ellipsis">{{ room.displayName }}</span>
          </button>
        </li>
      </ul>
    </template>
  </div>
</template>

<style scoped>
.page {
  padding-top: calc(16px + env(safe-area-inset-top));
}
.head {
  flex-wrap: wrap;
  margin-bottom: 14px;
}
@media (max-width: 480px) {
  .head h1 {
    flex-basis: 100%;
  }
}
.group {
  display: grid;
  gap: 10px;
  margin-bottom: 16px;
}
h2 {
  margin-block: 20px 8px;
}
</style>
