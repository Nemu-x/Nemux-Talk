<script setup lang="ts">
/** A switch that shows what is true on the server, and not what somebody has just clicked. */
defineProps<{ label: string; hint?: string; on: boolean; disabled?: boolean }>()
const emit = defineEmits<{ set: [on: boolean] }>()
function change(event: Event, now: boolean) {
  const box = event.target as HTMLInputElement
  const wanted = box.checked
  box.checked = now
  emit('set', wanted)
}
</script>

<template>
  <label class="item">
    <span class="grow">
      <span class="block">{{ label }}</span>
      <span v-if="hint" class="small muted block">{{ hint }}</span>
    </span>
    <input type="checkbox" role="switch" :checked="on" :disabled="disabled" @change="change($event, on)" />
  </label>
</template>
