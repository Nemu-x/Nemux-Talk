<script setup lang="ts">
import {
  Ban,
  Bell,
  EllipsisVertical,
  Mail,
  MessageCircle,
  Shield,
  ShieldOff,
  UserMinus,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
} from '@lucide/vue'
import {
  MODERATOR_TYPES,
  type Participant,
  ParticipantType,
  Permission,
  type Room,
  RoomType,
} from '@nemux/shared'
import { computed, ref, shallowRef, watch } from 'vue'
import { t } from '../i18n'
import { errorText } from '../lib/errors'
import { readableName } from '../lib/people'
import { services } from '../lib/services'
import { isGroup } from '../lib/urls'
import { personKey, useCreate } from '../stores/create'
import { useUi } from '../stores/ui'
import AvatarImage from './AvatarImage.vue'
import ContactSearch from './ContactSearch.vue'
import PopMenu from './PopMenu.vue'

const props = defineProps<{ room: Room }>()
const { api, capabilities, user } = services()
const ui = useUi()
const create = useCreate()
const people = shallowRef<Participant[] | null>(null)
const problem = shallowRef<unknown>(null)
const query = ref('')
const PAGE = 50
const limit = ref(PAGE)
const adding = ref(false)
const moderator = computed(() => MODERATOR_TYPES.includes(props.room.participantType) && isGroup(props.room))
const isModerator = (person: Participant) => MODERATOR_TYPES.includes(person.participantType)
const isMe = (person: Participant) => person.actorType === 'users' && person.actorId === user.id

async function load() {
  const { token } = props.room
  try {
    const list = await api.participants(token)
    if (token !== props.room.token) return
    people.value = list
    problem.value = null
  } catch (error) {
    if (token === props.room.token) problem.value = error
  }
}
watch(
  () => props.room.token,
  () => {
    people.value = null
    query.value = ''
    limit.value = PAGE
    adding.value = false
    void load()
  },
  { immediate: true },
)
const rank = (person: Participant) =>
  Number(!isMe(person)) * 4 + Number(!isModerator(person)) * 2 + Number(!person.sessionIds.length)
const matching = computed(() => {
  const needle = query.value.trim().toLocaleLowerCase()
  return (people.value ?? [])
    .filter((person) => !needle || person.displayName.toLocaleLowerCase().includes(needle))
    .sort((a, b) => rank(a) - rank(b) || a.displayName.localeCompare(b.displayName))
})
watch(query, () => (limit.value = PAGE))
function role(person: Participant): string {
  if (person.actorType === 'groups') return t('people.group')
  if (person.actorType === 'circles') return t('people.team')
  if (person.actorType === 'emails') return t('people.guest')
  if (person.actorType === 'guests') return t('people.guest')
  if (!isGroup(props.room)) return ''
  if (person.participantType === ParticipantType.Owner) return t('info.owner')
  return isModerator(person) ? t('info.moderator') : ''
}

// --- adding
const canAdd = computed(
  () => !props.room.remoteServer && (moderator.value || props.room.type === RoomType.OneToOne),
)
function add() {
  if (props.room.type !== RoomType.OneToOne) {
    adding.value = !adding.value
    return
  }
  // A talk of two stays one. More people get a new group, and nobody gets to read the old messages.
  const { name: id, displayName: label, token } = props.room
  create.open('people', { members: [{ id, label, source: 'users' }], from: token })
}
const present = computed(
  () => people.value?.map((person) => personKey({ id: person.actorId, source: person.actorType })) ?? [],
)
async function pick(person: Parameters<typeof create.toggle>[0]) {
  if (present.value.includes(personKey(person))) return
  await create.guarded(async () => create.add(props.room, [person]))
  await load()
}

// --- what a moderator can do with somebody
const menu = shallowRef<{ person: Participant; x: number; y: number } | null>(null)
function openMenu(event: MouseEvent, person: Participant) {
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
  menu.value = { person, x: box.right - 268, y: box.bottom }
}
const limited = (person: Participant) =>
  person.attendeePermissions !== 0 && !(person.attendeePermissions & Permission.PublishAudio)
/** Read, write and react, but no sound, picture or screen. */
const LISTENER = Permission.Custom | Permission.JoinCall | Permission.Chat | Permission.React
async function act(action: () => Promise<unknown>) {
  try {
    // It reads who the menu belongs to before the menu is gone.
    const running = action()
    menu.value = null
    await running
  } catch (error) {
    ui.toast(errorText(error), 'error')
  }
  await load()
}
async function remove(person: Participant, ban = false) {
  menu.value = null
  const name = readableName(person.displayName)
  const sure = await ui.ask({
    title: t(ban ? 'people.banTitle' : 'people.removeTitle', { name }),
    text: t(ban ? 'people.banText' : 'people.removeText', { room: props.room.displayName }),
    confirm: t(ban ? 'people.ban' : 'people.remove'),
    danger: true,
  })
  if (!sure) return
  await act(() =>
    ban
      ? api.ban(props.room.token, person.actorType, person.actorId)
      : api.removeParticipant(props.room.token, person.attendeeId),
  )
}
const canWrite = (person: Participant) => person.actorType === 'users' && !isMe(person)
const canManage = (person: Participant) =>
  moderator.value && !isMe(person) && person.participantType !== ParticipantType.Owner
const hasMenu = (person: Participant) => isGroup(props.room) && (canWrite(person) || canManage(person))
defineExpose({ add, load })
</script>

<template>
  <div class="people">
    <button v-if="canAdd" class="item" data-testid="add-people" @click="add">
      <span class="plus"><UserPlus :size="19" aria-hidden="true" /></span>
      {{ t(isGroup(room) ? 'info.add' : 'info.addToNew') }}
    </button>
    <ContactSearch
      v-if="adding"
      everything
      autofocus
      :token="room.token"
      :selected="present"
      :placeholder="t('create.whoHint')"
      @pick="pick"
    />
    <input
      v-else-if="(people?.length ?? 0) > 10"
      v-model="query"
      class="field"
      type="search"
      :placeholder="t('people.search')"
      :aria-label="t('people.search')"
    />
    <p v-if="problem" role="alert">
      {{ errorText(problem) }} <button class="btn" @click="load">{{ t('common.retry') }}</button>
    </p>
    <ul v-else-if="!people" class="list" :aria-label="t('common.loading')">
      <li v-for="index in 3" :key="index" class="item">
        <span class="skeleton round" /><span class="skeleton grow" />
      </li>
    </ul>
    <p v-else-if="!matching.length" class="muted note">{{ t('contacts.empty') }}</p>
    <ul class="list">
      <li
        v-for="person in matching.slice(0, limit)"
        :key="person.attendeeId"
        class="item person"
        data-testid="participant"
      >
        <span v-if="['groups', 'circles', 'emails'].includes(person.actorType)" class="plus">
          <component :is="person.actorType === 'emails' ? Mail : Users" :size="18" aria-hidden="true" />
        </span>
        <AvatarImage
          v-else
          :user-id="person.actorType === 'users' ? person.actorId : null"
          :name="person.displayName"
          :size="36"
          :status="person.status"
        />
        <span class="grow">
          <span class="ellipsis block"
            >{{ readableName(person.displayName)
            }}<template v-if="isMe(person)"> ({{ t('common.you') }})</template></span
          >
          <span v-if="role(person) || limited(person)" class="small muted ellipsis block">{{
            [role(person), limited(person) ? t('people.listener') : ''].filter(Boolean).join(', ')
          }}</span>
        </span>
        <button
          v-if="hasMenu(person)"
          class="icon-btn"
          :aria-label="t('people.options', { name: readableName(person.displayName) })"
          data-testid="participant-menu"
          @click="openMenu($event, person)"
        >
          <EllipsisVertical :size="18" />
        </button>
      </li>
    </ul>
    <button v-if="matching.length > limit" class="btn" @click="limit += PAGE">
      {{ t('people.more', { count: matching.length - limit }) }}
    </button>

    <PopMenu
      v-if="menu"
      :x="menu.x"
      :y="menu.y"
      :label="readableName(menu.person.displayName)"
      @close="menu = null"
    >
      <button v-if="canWrite(menu.person)" @click="create.talkTo({ id: menu.person.actorId })">
        <MessageCircle :size="18" aria-hidden="true" /> {{ t('people.write') }}
      </button>
      <template v-if="canManage(menu.person)">
        <button
          v-if="room.hasCall && !menu.person.inCall && capabilities.has('send-call-notification')"
          @click="act(() => api.ring(room.token, menu!.person.attendeeId))"
        >
          <Bell :size="18" aria-hidden="true" /> {{ t('people.ring') }}
        </button>
        <button
          v-if="menu.person.actorType === 'users' || menu.person.actorType === 'emails'"
          data-testid="toggle-moderator"
          @click="
            act(() => api.setModerator(room.token, menu!.person.attendeeId, !isModerator(menu!.person)))
          "
        >
          <component :is="isModerator(menu.person) ? ShieldOff : Shield" :size="18" aria-hidden="true" />
          {{ t(isModerator(menu.person) ? 'people.demote' : 'people.promote') }}
        </button>
        <button
          v-if="!isModerator(menu.person) && menu.person.actorType !== 'groups'"
          @click="
            act(() =>
              api.setAttendeePermissions(
                room.token,
                menu!.person.attendeeId,
                limited(menu!.person) ? 0 : LISTENER,
              ),
            )
          "
        >
          <component :is="limited(menu.person) ? Volume2 : VolumeX" :size="18" aria-hidden="true" />
          {{ t(limited(menu.person) ? 'people.unlimit' : 'people.limit') }}
        </button>
        <button
          v-if="menu.person.actorType === 'emails'"
          @click="act(() => api.resendInvitation(room.token, menu!.person.attendeeId))"
        >
          <Mail :size="18" aria-hidden="true" /> {{ t('people.resend') }}
        </button>
        <button class="danger" data-testid="remove-participant" @click="remove(menu.person)">
          <UserMinus :size="18" aria-hidden="true" /> {{ t('people.remove') }}
        </button>
        <button
          v-if="capabilities.has('ban-v1') && ['users', 'guests', 'emails'].includes(menu.person.actorType)"
          class="danger"
          @click="remove(menu.person, true)"
        >
          <Ban :size="18" aria-hidden="true" /> {{ t('people.ban') }}
        </button>
      </template>
    </PopMenu>
  </div>
</template>

<style scoped>
.people {
  display: grid;
  gap: 6px;
}
.person {
  content-visibility: auto;
  contain-intrinsic-size: auto 56px;
}
.plus {
  display: grid;
  place-items: center;
  flex: none;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  color: var(--link);
  background: var(--surface-2);
}
.danger {
  color: var(--danger);
}
.note {
  padding: 12px;
}
</style>
