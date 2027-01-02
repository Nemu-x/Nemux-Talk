<script setup lang="ts">
import { CalendarDays, Compass, MessageCircle, Phone, Users, Video, X } from '@lucide/vue'
import type { ContactSuggestion } from '@nemux/shared'
import { computed, ref, shallowRef } from 'vue'
import ContactSearch from '../components/ContactSearch.vue'
import { t } from '../i18n'
import { services } from '../lib/services'
import { personKey, useCreate } from '../stores/create'

const { capabilities, config } = services()
const create = useCreate()
const canCreate = capabilities.config('conversations', 'can-create', true)
const calls = capabilities.callsEnabled && config.features.audioCalls
/** null as long as nobody wants to choose several people. */
const chosen = shallowRef<ContactSuggestion[] | null>(null)
const keys = computed(() => chosen.value?.map(personKey) ?? null)
const query = ref('')
function pick(person: ContactSuggestion) {
  if (!chosen.value) {
    void create.talkTo(person)
    return
  }
  const key = personKey(person)
  chosen.value = keys.value!.includes(key)
    ? chosen.value.filter((item) => personKey(item) !== key)
    : [...chosen.value, person]
}
function go(step: 'details' | 'meeting') {
  create.open(step, { members: chosen.value ?? [] })
  chosen.value = null
}
</script>

<template>
  <div class="page contacts">
    <div class="row head">
      <h1 class="grow">{{ t('nav.contacts') }}</h1>
      <template v-if="canCreate">
        <button
          v-if="chosen"
          class="icon-btn"
          :aria-label="t('common.cancel')"
          data-testid="select-cancel"
          @click="chosen = null"
        >
          <X :size="20" />
        </button>
        <template v-else>
          <button class="btn" data-testid="select-people" @click="chosen = []">
            {{ t('contacts.select') }}
          </button>
          <button class="btn primary" data-testid="contacts-group" @click="create.open('people')">
            <Users :size="18" aria-hidden="true" /> {{ t('contacts.newGroup') }}
          </button>
        </template>
      </template>
    </div>
    <button
      v-if="capabilities.has('listable-rooms') && !chosen && !query"
      class="item find"
      @click="create.open('find')"
    >
      <Compass :size="21" aria-hidden="true" />
      <span class="grow">
        <strong class="block">{{ t('create.find') }}</strong>
        <span class="small muted block">{{ t('contacts.openHint') }}</span>
      </span>
    </button>
    <ContactSearch :selected="keys" @pick="pick" @query="query = $event">
      <template v-if="!chosen" #action="{ contact }">
        <button
          class="icon-btn"
          :aria-label="t('contacts.write', { name: contact.label })"
          @click="create.talkTo(contact)"
        >
          <MessageCircle :size="19" />
        </button>
        <button
          v-if="calls"
          class="icon-btn"
          :aria-label="t('contacts.call', { name: contact.label })"
          data-testid="contact-call"
          @click="create.talkTo(contact, 'audio')"
        >
          <Phone :size="19" />
        </button>
        <button
          v-if="calls && config.features.videoCalls"
          class="icon-btn video"
          :aria-label="t('contacts.videoCall', { name: contact.label })"
          @click="create.talkTo(contact, 'video')"
        >
          <Video :size="20" />
        </button>
      </template>
    </ContactSearch>
    <div v-if="chosen" class="bar row" data-testid="selection">
      <span class="grow">{{ t('contacts.selected', { count: chosen.length }) }}</span>
      <button class="btn" :disabled="!chosen.length" @click="go('meeting')">
        <CalendarDays :size="18" aria-hidden="true" /> {{ t('create.meeting') }}
      </button>
      <button
        class="btn primary"
        :disabled="!chosen.length"
        data-testid="selection-group"
        @click="go('details')"
      >
        <Users :size="18" aria-hidden="true" /> {{ t('create.group') }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.page {
  padding-top: calc(16px + env(safe-area-inset-top));
}
.head {
  margin-bottom: 14px;
}
.btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.find {
  margin-bottom: 10px;
  background: var(--surface-2);
}
.bar {
  position: sticky;
  bottom: 0;
  padding: 10px 0;
  background: var(--surface);
  border-top: 1px solid var(--line);
}
@media (max-width: 480px) {
  .video {
    display: none;
  }
  .bar {
    flex-wrap: wrap;
  }
  .bar .btn {
    flex: 1;
    justify-content: center;
  }
}
</style>
