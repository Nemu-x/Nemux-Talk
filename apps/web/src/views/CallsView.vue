<script setup lang="ts">
import { CalendarDays, Link, Phone, PhoneMissed, Video } from '@lucide/vue'
import type { Meeting } from '@nemux/shared'
import { ApiError } from '@nemux/talk-api'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import AvatarImage from '../components/AvatarImage.vue'
import { formatDay, formatDuration, formatListTime, formatTime, t } from '../i18n'
import { isMissed, tokenOf } from '../lib/calls'
import { errorText } from '../lib/errors'
import { previewText } from '../lib/markdown'
import { services } from '../lib/services'
import { useCall } from '../stores/call'
import { useCreate } from '../stores/create'
import { useHistory } from '../stores/history'
import { useRooms } from '../stores/rooms'
import { useUi } from '../stores/ui'

const { api, capabilities, config } = services()
const rooms = useRooms()
const create = useCreate()
const call = useCall()
const ui = useUi()
const history = useHistory()
const router = useRouter()
const enabled = capabilities.callsEnabled && config.features.audioCalls
const canCreate = capabilities.config('conversations', 'can-create', true)
const open = (token: string) => router.push({ name: 'chat', params: { token } })
onMounted(() => void history.load())
watch(
  () => rooms.loaded,
  (loaded) => loaded && void history.load(),
)

const now = ref(Date.now())
const clock = setInterval(() => (now.value = Date.now()), 20_000)
onBeforeUnmount(() => clearInterval(clock))
const running = computed(() => rooms.calls.filter((room) => !room.isArchived))
const meetings = computed(() => history.meetings.filter((item) => item.end * 1000 > now.value))
const soon = (meeting: Meeting) => meeting.start * 1000 < now.value + 10 * 60_000
const when = (meeting: Meeting) =>
  `${formatDay(meeting.start)}, ${formatTime(meeting.start)} – ${formatTime(meeting.end)}`

// --- a link that somebody has got
const joining = ref(false)
const link = ref('')
/** Asked for only after the server has refused without one. */
const secret = ref<string | null>(null)
async function join() {
  const token = tokenOf(link.value)
  if (!token) {
    ui.toast(t('calls.badLink'), 'error')
    return
  }
  try {
    const known = rooms.byToken.get(token) ?? (await api.room(token).catch(() => null))
    // Taking part begins here, and not by looking at the link.
    const room = known ?? (await api.joinRoom(token, true, secret.value ?? undefined))
    joining.value = false
    link.value = ''
    secret.value = null
    create.show(room)
  } catch (error) {
    if (error instanceof ApiError && error.status === 403 && secret.value === null) secret.value = ''
    else ui.toast(errorText(error), 'error')
  }
}
</script>

<template>
  <div class="page calls">
    <h1>{{ t('nav.calls') }}</h1>
    <p v-if="!enabled" class="muted">{{ t('calls.disabled') }}</p>
    <template v-else>
      <div class="ways">
        <button class="btn primary" data-testid="new-call" @click="router.push({ name: 'contacts' })">
          <Phone :size="18" aria-hidden="true" /> {{ t('calls.new') }}
        </button>
        <button v-if="canCreate" class="btn" data-testid="calls-meeting" @click="create.open('meeting')">
          <CalendarDays :size="18" aria-hidden="true" /> {{ t('calls.meeting') }}
        </button>
        <button class="btn" :aria-expanded="joining" data-testid="join-link" @click="joining = !joining">
          <Link :size="18" aria-hidden="true" /> {{ t('calls.byLink') }}
        </button>
      </div>
      <form v-if="joining" class="row" @submit.prevent="join">
        <input
          v-model="link"
          class="field grow"
          inputmode="url"
          :placeholder="t('calls.link')"
          :aria-label="t('calls.link')"
          data-testid="link-field"
          @input="secret = null"
        />
        <input
          v-if="secret !== null"
          v-model="secret"
          class="field grow"
          type="password"
          autocomplete="off"
          :placeholder="t('create.password')"
          :aria-label="t('create.password')"
        />
        <button class="btn primary" :disabled="!link.trim()">{{ t('calls.open') }}</button>
      </form>

      <div v-for="room in running" :key="room.token" class="live" data-testid="running-call">
        <AvatarImage :room="room" />
        <button class="grow title" @click="open(room.token)">
          <strong class="ellipsis block">{{ room.displayName }}</strong>
          <span class="small block">{{
            t('calls.running', { time: formatDuration(now / 1000 - room.callStartTime) })
          }}</span>
        </button>
        <button
          v-if="call.token !== room.token"
          class="btn primary"
          @click="call.prepare(room.token, call.isVideo(room))"
        >
          <component :is="call.isVideo(room) ? Video : Phone" :size="18" aria-hidden="true" />
          {{ t('call.join') }}
        </button>
      </div>

      <template v-if="capabilities.has('dashboard-event-rooms')">
        <h2>{{ t('calls.upcoming') }}</h2>
        <p v-if="!meetings.length" class="muted">{{ t('calls.noUpcoming') }}</p>
        <ul v-else class="list">
          <li v-for="meeting in meetings" :key="`${meeting.token}-${meeting.start}`" class="entry">
            <span class="day" aria-hidden="true"><CalendarDays :size="21" /></span>
            <button class="grow title" data-testid="meeting" @click="open(meeting.token)">
              <strong class="ellipsis block">{{ meeting.name || meeting.roomName }}</strong>
              <span class="small muted ellipsis block">{{ when(meeting) }}</span>
            </button>
            <button v-if="soon(meeting)" class="btn primary" @click="call.prepare(meeting.token, false)">
              {{ t('call.join') }}
            </button>
          </li>
        </ul>
        <p class="small muted">{{ t('calls.upcomingHint') }}</p>
      </template>

      <h2>{{ t('calls.recent') }}</h2>
      <p v-if="!history.calls.length" class="muted">
        {{ t(history.busy ? 'common.loading' : 'calls.noRecent') }}
      </p>
      <ul class="list">
        <li
          v-for="{ room, message } in history.calls"
          :key="message.id"
          class="entry"
          data-testid="past-call"
        >
          <AvatarImage :room="room" :size="40" />
          <button class="grow title" @click="open(room.token)">
            <strong class="ellipsis block">{{ room.displayName }}</strong>
            <span class="small ellipsis block" :class="isMissed(message) ? 'missed' : 'muted'">
              <PhoneMissed v-if="isMissed(message)" :size="13" aria-hidden="true" />
              {{ previewText(message) }}
            </span>
          </button>
          <time class="small muted">{{ formatListTime(message.timestamp) }}</time>
          <button
            v-if="room.canStartCall"
            class="icon-btn"
            :aria-label="t('calls.again', { name: room.displayName })"
            @click="call.prepare(room.token, false)"
          >
            <Phone :size="19" />
          </button>
        </li>
      </ul>
      <p class="small muted">{{ t('calls.recentHint') }}</p>
    </template>
  </div>
</template>

<style scoped>
.page {
  padding-top: calc(16px + env(safe-area-inset-top));
}
.page > * + * {
  margin-top: 12px;
}
h2 {
  padding-top: 12px;
}
.ways {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.live {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  border-radius: 16px;
  color: var(--selected-text);
  background: var(--selected);
}
.entry {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 58px;
  padding: 0 4px 0 12px;
}
.title {
  min-height: 48px;
  padding: 0;
  text-align: start;
}
.day {
  display: grid;
  place-items: center;
  flex: none;
  width: 40px;
  height: 40px;
  border-radius: 12px;
  color: var(--link);
  background: var(--surface-2);
}
.missed {
  color: var(--danger);
}
@media (max-width: 480px) {
  .ways .btn {
    flex: 1 1 auto;
    justify-content: center;
  }
}
</style>
