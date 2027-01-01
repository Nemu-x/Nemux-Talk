<script setup lang="ts">
import { Phone } from '@lucide/vue'
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import AvatarImage from '../components/AvatarImage.vue'
import { formatListTime, t } from '../i18n'
import { previewText } from '../lib/markdown'
import { services } from '../lib/services'
import { useRooms } from '../stores/rooms'

const rooms = useRooms()
const router = useRouter()
const enabled = services().capabilities.callsEnabled
const recent = computed(() =>
  rooms.sorted.filter((room) => !room.hasCall && room.lastMessage?.systemMessage.startsWith('call_')),
)
const open = (token: string) => router.push({ name: 'chat', params: { token } })
</script>

<template>
  <div class="page">
    <h1>{{ t('nav.calls') }}</h1>
    <p v-if="!enabled" class="muted">{{ t('calls.disabled') }}</p>
    <template v-else>
      <h2>{{ t('calls.active') }}</h2>
      <p v-if="!rooms.calls.length" class="muted">{{ t('calls.none') }}</p>
      <ul class="list">
        <li v-for="room in rooms.calls" :key="room.token">
          <button class="item" @click="open(room.token)">
            <AvatarImage :room="room" /><span class="grow ellipsis">{{ room.displayName }}</span>
            <span class="live"><Phone :size="16" /> {{ t('call.join') }}</span>
          </button>
        </li>
      </ul>
      <h2>{{ t('calls.recent') }}</h2>
      <p class="small muted">{{ t('calls.recentHint') }}</p>
      <p v-if="!recent.length" class="muted">{{ t('calls.noRecent') }}</p>
      <ul class="list">
        <li v-for="room in recent" :key="room.token">
          <button class="item" @click="open(room.token)">
            <AvatarImage :room="room" />
            <span class="grow">
              <span class="ellipsis block">{{ room.displayName }}</span>
              <span class="small muted ellipsis block">{{
                room.lastMessage ? previewText(room.lastMessage) : ''
              }}</span>
            </span>
            <time class="small muted">{{ formatListTime(room.lastActivity) }}</time>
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
h2 {
  margin-block: 22px 8px;
}
.live {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--ok);
}
.block {
  display: block;
}
</style>
