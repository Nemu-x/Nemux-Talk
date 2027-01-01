<script setup lang="ts">
import { computed, ref } from 'vue'
import { t } from '../i18n'
import { vFocusInside } from '../lib/focus'
import { filterRooms, useRooms } from '../stores/rooms'
import AvatarImage from './AvatarImage.vue'

defineProps<{ title: string }>()
const emit = defineEmits<{ pick: [token: string]; close: [] }>()
const rooms = useRooms()
const query = ref('')
const list = computed(() =>
  filterRooms(rooms.sorted, 'all', query.value)
    .filter((room) => !room.readOnly)
    .slice(0, 50),
)
</script>

<template>
  <div class="overlay" @click.self="emit('close')" @keydown.esc="emit('close')">
    <div v-focus-inside class="dialog" role="dialog" aria-modal="true" :aria-label="title">
      <h2>{{ title }}</h2>
      <input
        v-model="query"
        class="field"
        type="search"
        :placeholder="t('common.search')"
        :aria-label="t('common.search')"
      />
      <ul class="list">
        <li v-for="room in list" :key="room.token">
          <button class="item" @click="emit('pick', room.token)">
            <AvatarImage :room="room" :size="36" /><span class="ellipsis">{{ room.displayName }}</span>
          </button>
        </li>
      </ul>
      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
    </div>
  </div>
</template>
