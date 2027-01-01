<script setup lang="ts">
import { computed } from 'vue'
import { RouterView, useRoute } from 'vue-router'
import RoomList from '../components/RoomList.vue'
import { t } from '../i18n'
import { services } from '../lib/services'

const route = useRoute()
const open = computed(() => route.name === 'chat')
const { branding } = services().config
</script>

<template>
  <div class="split" :class="{ open }">
    <RoomList class="side" />
    <div class="content">
      <RouterView v-if="open" />
      <div v-else class="empty">
        <div class="welcome" data-testid="welcome">
          <img v-if="branding.logoUrl" :src="branding.logoUrl" alt="" />
          <h1 v-if="branding.welcomeTitle">{{ branding.welcomeTitle }}</h1>
          <p v-if="branding.welcomeText" class="text">{{ branding.welcomeText }}</p>
          <p class="muted">{{ t('chats.select') }}</p>
        </div>
      </div>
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
  overflow-y: auto;
}
.welcome {
  display: grid;
  justify-items: center;
  gap: 12px;
  max-width: 46ch;
  padding: 24px;
  text-align: center;
}
.welcome img {
  max-width: 160px;
  max-height: 96px;
}
.text {
  white-space: pre-line;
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
