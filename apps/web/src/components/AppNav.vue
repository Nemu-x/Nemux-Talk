<script setup lang="ts">
import { Cloud, MessageCircle, Phone, Settings, SquareArrowOutUpRight, Users } from '@lucide/vue'
import { computed } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { t } from '../i18n'
import { openOutside, outsideLinks } from '../lib/outside'
import { useRooms } from '../stores/rooms'

const rooms = useRooms()
const route = useRoute()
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
const isCurrent = (name: string) => route.name === name || (name === 'chats' && inChat.value)
</script>

<template>
  <nav :class="{ 'in-chat': inChat }">
    <RouterLink
      v-for="item in items"
      :key="item.name"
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
    <a
      v-for="item in outside"
      :key="item.name"
      class="outside"
      :href="item.href"
      :data-testid="`nav-${item.name}`"
      @click="openOutside($event, item.href)"
    >
      <component :is="symbols[item.name]" :size="21" aria-hidden="true" />
      <span class="label">{{ t(`nav.${item.name}`) }}</span>
    </a>
  </nav>
</template>

<style scoped>
nav {
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: 84px;
  padding: calc(12px + env(safe-area-inset-top)) 6px 12px max(6px, env(safe-area-inset-left));
  background: var(--nav);
}
a {
  display: grid;
  justify-items: center;
  align-content: center;
  gap: 3px;
  min-height: 56px;
  border-radius: 14px;
  color: var(--nav-text);
  text-decoration: none;
}
a:hover {
  background: color-mix(in srgb, var(--nav-text) 14%, transparent);
}
a.current {
  color: var(--nav-current);
  font-weight: 600;
  background: color-mix(in srgb, var(--nav-current) 15%, var(--nav));
}
a.outside:not(a.outside + a.outside) {
  margin-top: auto;
}
.label {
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
@media (max-width: 767px) {
  nav {
    flex-direction: row;
    width: auto;
    padding: 4px max(8px, env(safe-area-inset-right)) calc(4px + env(safe-area-inset-bottom))
      max(8px, env(safe-area-inset-left));
    border-top: 1px solid var(--line);
    background: var(--surface);
  }
  .outside {
    display: none;
  }
  nav.in-chat {
    display: none;
  }
  a {
    flex: 1;
    min-height: 50px;
    color: var(--muted);
  }
  a:hover {
    background: none;
  }
  a.current {
    color: var(--link);
    background: none;
  }
  /* The name of the page is in the picture of the thumb, so the mark is above it. */
  a.current .symbol::before {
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
