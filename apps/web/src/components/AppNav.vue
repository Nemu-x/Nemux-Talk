<script setup lang="ts">
import {
  Archive,
  Cloud,
  Folder,
  MessageCircle,
  PanelLeftClose,
  PanelLeftOpen,
  Phone,
  Plus,
  Settings,
  SquareArrowOutUpRight,
  Users,
} from '@lucide/vue'
import { computed } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { t } from '../i18n'
import { openOutside, outsideLinks } from '../lib/outside'
import { services } from '../lib/services'
import { useCreate } from '../stores/create'
import { type RoomFilter, useRooms } from '../stores/rooms'
import { useSettings } from '../stores/settings'
import AvatarImage from './AvatarImage.vue'

const rooms = useRooms()
const create = useCreate()
const settings = useSettings()
const route = useRoute()
const router = useRouter()
const { user } = services()
const items = [
  { name: 'chats', icon: MessageCircle },
  { name: 'calls', icon: Phone },
  { name: 'contacts', icon: Users },
  { name: 'settings', icon: Settings },
]
/** An open conversation uses the whole screen of a phone. */
const inChat = computed(() => route.name === 'chat')
const outside = outsideLinks()
const symbols = { nextcloud: Cloud, officialTalk: SquareArrowOutUpRight }
const isCurrent = (name: string) => String(route.name).startsWith(name) || (name === 'chats' && inChat.value)

const folders = computed<{ filter: RoomFilter; name: string; icon: typeof Folder }[]>(() => [
  ...rooms.tags.map((tag) => ({ filter: `tag:${tag.id}` as const, name: tag.name, icon: Folder })),
  { filter: 'archived', name: t('chats.filter.archived'), icon: Archive },
])
const inFolder = (filter: RoomFilter) => isCurrent('chats') && rooms.filter === filter
function openFolder(filter: RoomFilter) {
  rooms.filter = inFolder(filter) ? 'all' : filter
  if (!isCurrent('chats')) void router.push({ name: 'chats' })
}
</script>

<template>
  <nav :class="{ 'in-chat': inChat, small: settings.values.smallNavigation }">
    <button
      class="icon-btn resize"
      :aria-label="t(settings.values.smallNavigation ? 'nav.expand' : 'nav.collapse')"
      data-testid="nav-size"
      @click="settings.values.smallNavigation = !settings.values.smallNavigation"
    >
      <component :is="settings.values.smallNavigation ? PanelLeftOpen : PanelLeftClose" :size="20" />
    </button>
    <button class="entry new" data-testid="nav-create" @click="create.open()">
      <span class="symbol"><Plus :size="22" aria-hidden="true" /></span>
      <span class="label">{{ t('nav.create') }}</span>
    </button>
    <RouterLink
      v-for="item in items"
      :key="item.name"
      class="entry"
      :to="{ name: item.name }"
      :class="{ current: isCurrent(item.name) }"
      :data-testid="`nav-${item.name}`"
      :aria-current="isCurrent(item.name) ? 'page' : undefined"
    >
      <span class="symbol">
        <component :is="item.icon" :size="22" aria-hidden="true" />
        <span v-if="item.name === 'chats' && rooms.unreadTotal" class="badge strong">{{
          rooms.unreadTotal
        }}</span>
        <span v-if="item.name === 'calls' && rooms.calls.length" class="dot" />
      </span>
      <span class="label">{{ t(`nav.${item.name}`) }}</span>
    </RouterLink>
    <div class="folders" role="group" :aria-label="t('nav.folders')">
      <h2>{{ t('nav.folders') }}</h2>
      <button
        v-for="folder in folders"
        :key="folder.filter"
        class="entry"
        :class="{ current: inFolder(folder.filter) }"
        :aria-pressed="inFolder(folder.filter)"
        @click="openFolder(folder.filter)"
      >
        <component :is="folder.icon" :size="19" aria-hidden="true" />
        <span class="label ellipsis">{{ folder.name }}</span>
      </button>
    </div>
    <div class="outside">
      <a
        v-for="item in outside"
        :key="item.name"
        class="entry"
        :href="item.href"
        :data-testid="`nav-${item.name}`"
        @click="openOutside($event, item.href)"
      >
        <component :is="symbols[item.name]" :size="21" aria-hidden="true" />
        <span class="label">{{ t(`nav.${item.name}`) }}</span>
      </a>
      <RouterLink class="entry me" :to="{ name: 'settings' }" :aria-label="user.displayName">
        <AvatarImage :user-id="user.id" :name="user.displayName" :size="32" />
        <span class="label ellipsis">{{ user.displayName }}</span>
      </RouterLink>
    </div>
  </nav>
</template>

<style scoped>
nav {
  display: flex;
  flex: none;
  flex-direction: column;
  gap: 4px;
  width: 84px;
  padding: calc(12px + env(safe-area-inset-top)) 6px 12px max(6px, env(safe-area-inset-left));
  overflow: hidden auto;
  color: var(--nav-text);
  background: var(--nav);
}
.entry {
  display: grid;
  flex: none;
  justify-items: center;
  align-content: center;
  gap: 3px;
  min-height: 56px;
  border-radius: 14px;
  color: var(--nav-text);
  text-decoration: none;
}
.entry:hover,
.resize:hover {
  background: color-mix(in srgb, var(--nav-text) 14%, transparent);
}
.entry.current {
  color: var(--nav-current);
  font-weight: 600;
  background: var(--nav-active);
}
.new .symbol {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 14px;
  color: var(--on-accent);
  background: var(--accent);
}
.label {
  max-width: 100%;
  font-size: 11px;
}
.symbol {
  position: relative;
}
.symbol .badge {
  position: absolute;
  top: -9px;
  inset-inline-start: 13px;
  font-size: 11px;
  line-height: 18px;
  min-width: 18px;
  padding: 0 5px;
}
.dot {
  position: absolute;
  top: -2px;
  inset-inline-end: -4px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--ok);
}
.folders,
.resize {
  display: none;
}
.outside {
  display: grid;
  gap: 4px;
  margin-top: auto;
}
@media (min-width: 1200px) {
  .resize {
    display: inline-grid;
    align-self: center;
  }
  nav:not(.small) {
    width: 224px;
    padding-inline: max(10px, env(safe-area-inset-left)) 10px;
  }
  nav:not(.small) .resize {
    align-self: flex-end;
  }
  nav:not(.small) .entry {
    display: flex;
    align-items: center;
    gap: 14px;
    min-height: 46px;
    padding: 0 12px;
    text-align: start;
  }
  nav:not(.small) .label {
    font-size: 1em;
  }
  nav:not(.small) .new {
    justify-content: center;
    gap: 8px;
    margin-bottom: 8px;
    font-weight: 600;
    color: var(--on-accent);
    background: var(--accent);
  }
  nav:not(.small) .new:hover {
    filter: brightness(1.1);
  }
  nav:not(.small) .new .symbol {
    width: auto;
    height: auto;
  }
  nav:not(.small) .symbol {
    display: grid;
  }
  nav:not(.small) .folders {
    display: grid;
    gap: 2px;
    margin-top: 14px;
  }
  nav:not(.small) .folders .entry {
    min-height: 40px;
  }
  h2 {
    padding: 4px 12px;
    font-size: 0.8em;
    font-weight: 600;
  }
}
@media (max-width: 767px) {
  nav {
    flex-direction: row;
    width: auto;
    padding: 4px max(8px, env(safe-area-inset-right)) calc(4px + env(safe-area-inset-bottom))
      max(8px, env(safe-area-inset-left));
    overflow: visible;
    border-top: 1px solid var(--line);
    background: var(--surface);
  }
  .outside,
  .new {
    display: none;
  }
  nav.in-chat {
    display: none;
  }
  .entry {
    flex: 1;
    min-width: 0;
    min-height: 50px;
    color: var(--muted);
  }
  .entry:hover {
    background: none;
  }
  .entry.current {
    color: var(--link);
    background: none;
  }
  /* The name of the page is in the picture of the thumb, so the mark is above it. */
  .entry.current .symbol::before {
    position: absolute;
    z-index: -1;
    inset: -4px -18px;
    content: '';
    border-radius: 15px;
    background: var(--selected);
  }
  .symbol {
    z-index: 0;
  }
}
</style>
