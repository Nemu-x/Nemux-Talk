<script setup lang="ts">
import { computed } from 'vue'
import { RouterView, useRoute } from 'vue-router'
import RoomList from '../components/RoomList.vue'
import { t } from '../i18n'

const route = useRoute()
const open = computed(() => route.name === 'chat')
</script>

<template>
  <div class="split" :class="{ open }">
    <RoomList class="side" />
    <div class="content">
      <RouterView v-if="open" />
      <p v-else class="muted empty">{{ t('chats.select') }}</p>
    </div>
  </div>
</template>

<style scoped>
.split {
  display: flex;
  height: 100%;
}
.side {
  width: clamp(280px, 28vw, 380px);
  flex: none;
  border-inline-end: 1px solid var(--line);
}
.content {
  flex: 1;
  min-width: 0;
}
.empty {
  display: grid;
  place-items: center;
  height: 100%;
}
@media (max-width: 767px) {
  .side {
    width: 100%;
    border: 0;
  }
  .content,
  .open .side {
    display: none;
  }
  .open .content {
    display: block;
  }
}
</style>
