<script setup lang="ts">
import { X } from '@lucide/vue'
import { type Calendar, type Room } from '@nemux/shared'
import { computed, onMounted, ref, shallowRef } from 'vue'
import { t } from '../i18n'
import { services } from '../lib/services'
import { dayAt, fromLocalInput, toLocalInput } from '../lib/time'
import { errorText } from '../lib/errors'
import { personKey, suggestedName, useCreate } from '../stores/create'
import { useCall } from '../stores/call'
import { useUi } from '../stores/ui'
import ContactSearch from './ContactSearch.vue'
import SettingSwitch from './SettingSwitch.vue'

/** A conversation with people and, when somebody wants it for later, an entry in the calendar. */
const create = useCreate()
const call = useCall()
const ui = useUi()
const { api, capabilities, user } = services()
const title = ref('')
const nextHour = new Date().getHours() + 1
const start = ref(toLocalInput(dayAt(0, nextHour)))
const minutes = ref(30)
const link = ref(false)
const lobby = ref(false)
const password = ref('')
const calendars = shallowRef<Calendar[] | null>(null)
const calendar = ref('')
const adding = ref(create.members.length === 0)
const passwordNeeded = capabilities.config('conversations', 'force-passwords', false)
const canSchedule = computed(() => Boolean(calendars.value?.length))

onMounted(async () => {
  calendars.value = capabilities.has('schedule-meeting')
    ? await api.calendars(user.id).catch(() => [])
    : []
  // "personal" is the calendar that Nextcloud gives to everybody.
  calendar.value = (calendars.value.find((item) => item.uri === 'personal') ?? calendars.value[0])?.uri ?? ''
})
const ready = computed(
  () =>
    (title.value.trim() !== '' || create.members.length > 0) &&
    (!passwordNeeded || !link.value || password.value !== ''),
)
async function makeRoom(withLobby: boolean): Promise<Room | undefined> {
  create.access = link.value ? 'link' : 'closed'
  return create.createGroup({
    name: title.value.trim() || t('create.meetingWith', { names: suggestedName(create.members) }),
    password: link.value ? password.value : '',
    lobby: withLobby,
  })
}
async function now() {
  const room = await makeRoom(false)
  if (!room) return
  create.show(room)
  await call.prepare(room.token, false)
}
async function write(room: Room, begin: number): Promise<void> {
  try {
    await api.scheduleMeeting(room.token, {
      calendarUri: calendar.value,
      start: begin,
      end: begin + minutes.value * 60,
      title: room.displayName,
    })
    ui.toast(t('meeting.scheduled'))
  } catch (error) {
    // The conversation is there already, only the entry in the calendar is missing.
    ui.toast(t('meeting.notScheduled', { reason: errorText(error) }), 'error', {
      label: t('common.retry'),
      run: () => write(room, begin),
    })
  }
}
async function schedule() {
  const begin = fromLocalInput(start.value)
  if (begin * 1000 <= Date.now()) {
    ui.toast(t('error.reason.start'), 'error')
    return
  }
  const room = await makeRoom(lobby.value)
  if (!room) return
  await write(room, begin)
  create.show(room)
}
</script>

<template>
  <form class="inner" @submit.prevent="canSchedule ? schedule() : now()">
    <div class="scroll">
      <input
        v-model="title"
        class="field"
        maxlength="255"
        :placeholder="t('meeting.name')"
        :aria-label="t('meeting.name')"
        data-testid="meeting-name"
      />
      <template v-if="canSchedule">
        <label class="option">
          {{ t('meeting.start') }}
          <input v-model="start" class="field" type="datetime-local" data-testid="meeting-start" />
        </label>
        <label class="option">
          {{ t('meeting.length') }}
          <select v-model.number="minutes" class="field">
            <option v-for="value in [15, 30, 45, 60, 90, 120]" :key="value" :value="value">
              {{ t('meeting.minutes', { count: value }) }}
            </option>
          </select>
        </label>
        <label v-if="calendars!.length > 1" class="option">
          {{ t('meeting.calendar') }}
          <select v-model="calendar" class="field">
            <option v-for="item in calendars" :key="item.uri" :value="item.uri">{{ item.name }}</option>
          </select>
        </label>
      </template>
      <p v-else-if="calendars" class="small muted">{{ t('meeting.noCalendar') }}</p>
      <div class="chips">
        <button
          v-for="person in create.members"
          :key="personKey(person)"
          type="button"
          class="chip"
          :aria-label="t('create.without', { name: person.label })"
          @click="create.toggle(person)"
        >
          <span class="ellipsis">{{ person.label }}</span> <X :size="14" aria-hidden="true" />
        </button>
        <button type="button" class="chip" :aria-expanded="adding" @click="adding = !adding">
          {{ t('info.add') }}
        </button>
      </div>
      <ContactSearch
        v-if="adding"
        everything
        :placeholder="t('create.whoHint')"
        :selected="create.members.map(personKey)"
        @pick="create.toggle"
      />
      <SettingSwitch :label="t('manage.link')" :hint="t('manage.linkHint')" :on="link" @set="link = $event" />
      <input
        v-if="link && capabilities.has('conversation-creation-password')"
        v-model="password"
        class="field"
        type="password"
        autocomplete="new-password"
        :required="passwordNeeded"
        :placeholder="t(passwordNeeded ? 'create.password' : 'create.passwordOptional')"
        :aria-label="t('create.password')"
      />
      <SettingSwitch
        v-if="canSchedule && capabilities.has('webinary-lobby')"
        :label="t('manage.lobby')"
        :hint="t('meeting.lobbyHint')"
        :on="lobby"
        @set="lobby = $event"
      />
    </div>
    <footer class="row">
      <button
        type="button"
        class="btn grow"
        :class="{ primary: !canSchedule }"
        :disabled="create.busy || !ready"
        data-testid="meeting-now"
        @click="now"
      >
        {{ t('meeting.now') }}
      </button>
      <button
        v-if="canSchedule"
        class="btn primary grow"
        :disabled="create.busy || !ready || !start"
        data-testid="meeting-schedule"
      >
        {{ t('meeting.schedule') }}
      </button>
    </footer>
  </form>
</template>
