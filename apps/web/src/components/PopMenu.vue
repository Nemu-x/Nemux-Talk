<script setup lang="ts">
import { computed } from 'vue'
import { closeWithBack } from '../lib/back'
import { vFocusInside } from '../lib/focus'

/** A menu at a place on large screens, and from below on a phone. */
const props = defineProps<{ x: number; y: number; label: string }>()
const emit = defineEmits<{ close: [] }>()
closeWithBack(
  () => true,
  () => emit('close'),
)
const style = computed(() => ({
  position: 'fixed' as const,
  left: `${Math.max(8, Math.min(props.x, innerWidth - 276))}px`,
  ...(props.y > innerHeight / 2
    ? { bottom: `${Math.max(8, innerHeight - props.y)}px` }
    : { top: `${props.y}px` }),
}))
</script>

<template>
  <!-- Outside of scrolling lists, some of them are moved by a transform. -->
  <Teleport to="body">
    <div
      class="backdrop"
      @click.stop="emit('close')"
      @contextmenu.prevent="emit('close')"
      @keydown.esc.stop="emit('close')"
    >
      <div
        v-focus-inside
        class="menu sheet"
        data-testid="pop-menu"
        role="group"
        :aria-label="label"
        :style="style"
        @click.stop
      >
        <strong class="ellipsis block name">{{ label }}</strong>
        <slot />
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.backdrop {
  position: fixed;
  inset: 0;
  z-index: 60;
}
.menu {
  width: 268px;
  max-height: min(70vh, 560px);
  overflow-y: auto;
}
.name {
  padding: 8px 12px;
}
@media (max-width: 767px) {
  .backdrop {
    background: rgb(0 0 0 / 40%);
  }
  .menu {
    width: auto;
  }
}
</style>
