<script setup lang="ts">
import type { Room } from '@nemux/shared'
import { computed, ref, watch } from 'vue'
import { roomAvatar, userAvatar } from '../lib/urls'
import { useSettings } from '../stores/settings'

const props = withDefaults(
  defineProps<{ room?: Room; userId?: string | null; name?: string; size?: number; status?: string }>(),
  { room: undefined, userId: null, name: '', size: 44, status: undefined },
)
const settings = useSettings()
const failed = ref(false)
const source = computed(() => {
  if (props.room) return roomAvatar(props.room, settings.dark)
  return props.userId ? userAvatar(props.userId, props.size) : null
})
watch(source, () => (failed.value = false))
const initial = computed(
  () => (props.room?.displayName ?? props.name).trim().charAt(0).toLocaleUpperCase() || '?',
)
</script>

<template>
  <span
    class="avatar"
    :style="{ width: `${size}px`, height: `${size}px`, fontSize: `${size * 0.42}px` }"
    aria-hidden="true"
  >
    <img
      v-if="source && !failed"
      :src="source"
      alt=""
      loading="lazy"
      decoding="async"
      @error="failed = true"
    />
    <span v-else>{{ initial }}</span>
    <i v-if="status && status !== 'offline' && status !== 'invisible'" :class="status" />
  </span>
</template>

<style scoped>
.avatar {
  position: relative;
  display: inline-grid;
  place-items: center;
  flex: none;
  border-radius: 50%;
  font-weight: 600;
  color: var(--on-accent);
  background: var(--accent);
}
img {
  width: 100%;
  height: 100%;
  border-radius: 50%;
  object-fit: cover;
  background: var(--surface-2);
}
i {
  position: absolute;
  inset-inline-end: 0;
  bottom: 0;
  width: 12px;
  height: 12px;
  border: 2px solid var(--surface);
  border-radius: 50%;
  background: var(--ok);
}
i.away {
  background: var(--warn);
}
i.dnd,
i.busy {
  background: var(--danger);
}
</style>
