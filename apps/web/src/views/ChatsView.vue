<script setup lang="ts">
import { computed, useTemplateRef } from 'vue'
import { RouterView, useRoute } from 'vue-router'
import RoomList from '../components/RoomList.vue'
import { t } from '../i18n'
import { services } from '../lib/services'
import { SIDEBAR, useSettings } from '../stores/settings'

const route = useRoute()
const open = computed(() => route.name === 'chat')
const { branding } = services().config

// --- the width of the list
const settings = useSettings()
const list = useTemplateRef<InstanceType<typeof RoomList>>('list')
const element = () => list.value?.$el as HTMLElement | undefined
const width = computed(() =>
  settings.values.sidebar ? `min(${settings.values.sidebar}px, 50vw)` : undefined,
)
function resize(value: number) {
  settings.values.sidebar = Math.round(Math.min(SIDEBAR.max, Math.max(SIDEBAR.min, value)))
}
function grab(event: PointerEvent) {
  const handle = event.currentTarget as HTMLElement
  handle.setPointerCapture(event.pointerId)
  const box = element()?.getBoundingClientRect()
  if (!box) return
  const rtl = getComputedStyle(handle).direction === 'rtl'
  const move = (next: PointerEvent) => resize(rtl ? box.right - next.clientX : next.clientX - box.left)
  handle.addEventListener('pointermove', move)
  handle.addEventListener('lostpointercapture', () => handle.removeEventListener('pointermove', move), {
    once: true,
  })
}
function nudge(event: KeyboardEvent) {
  const by = { ArrowLeft: -16, ArrowRight: 16 }[event.key]
  const now = element()?.offsetWidth
  if (!by || !now) return
  event.preventDefault()
  resize(now + by)
}
</script>

<template>
  <div class="split" :class="{ open }">
    <RoomList ref="list" class="side" :style="{ '--width': width }" />
    <div
      class="handle"
      role="separator"
      aria-orientation="vertical"
      tabindex="0"
      :aria-label="t('chats.resize')"
      :aria-valuemin="SIDEBAR.min"
      :aria-valuemax="SIDEBAR.max"
      :aria-valuenow="settings.values.sidebar || undefined"
      data-testid="sidebar-handle"
      @pointerdown.prevent="grab"
      @keydown="nudge"
      @dblclick="settings.values.sidebar = 0"
    />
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
  width: var(--width, clamp(280px, 28vw, 380px));
  flex: none;
  border-inline-end: 1px solid var(--line);
}
.handle {
  z-index: 3;
  width: 9px;
  margin-inline: -5px -4px;
  flex: none;
  cursor: col-resize;
  touch-action: none;
}
.handle:hover,
.handle:focus-visible {
  outline: 0;
  background: linear-gradient(to right, transparent 3px, var(--accent) 3px 6px, transparent 6px);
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
  .handle,
  .content,
  .open .side {
    display: none;
  }
  .open .content {
    display: block;
  }
}
</style>
