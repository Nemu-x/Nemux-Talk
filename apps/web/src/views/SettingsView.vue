<script setup lang="ts">
import { Bell, CircleUser, Info, Palette, Phone, Stethoscope, Volume2 } from '@lucide/vue'
import { onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AboutSettings from '../components/settings/AboutSettings.vue'
import AccountSettings from '../components/settings/AccountSettings.vue'
import AppearanceSettings from '../components/settings/AppearanceSettings.vue'
import CallSettings from '../components/settings/CallSettings.vue'
import DiagnosticsSettings from '../components/settings/DiagnosticsSettings.vue'
import PushSettings from '../components/settings/PushSettings.vue'
import SoundSettings from '../components/settings/SoundSettings.vue'
import { t } from '../i18n'

const sections = [
  { name: 'account', icon: CircleUser, component: AccountSettings },
  { name: 'appearance', icon: Palette, component: AppearanceSettings },
  { name: 'sounds', icon: Volume2, component: SoundSettings },
  { name: 'notifications', icon: Bell, component: PushSettings },
  { name: 'calls', icon: Phone, component: CallSettings },
  { name: 'diagnostics', icon: Stethoscope, component: DiagnosticsSettings },
  { name: 'about', icon: Info, component: AboutSettings },
]
const route = useRoute()
const router = useRouter()
const page = useTemplateRef<HTMLElement>('page')
const jump = useTemplateRef<HTMLElement>('jump')
const current = ref('account')

/** Notifications and the offer for push link to a section, also while this page is open. */
function show(hash: string) {
  if (sections.some(({ name }) => `#${name}` === hash)) document.querySelector(hash)?.scrollIntoView()
}
function onScroll() {
  const element = page.value
  if (!element) return
  const line = element.getBoundingClientRect().top + 120
  const end = element.scrollTop + element.clientHeight >= element.scrollHeight - 4
  const seen = sections.filter(
    ({ name }) => document.getElementById(name)!.getBoundingClientRect().top <= line,
  )
  current.value = (end ? sections.at(-1) : (seen.at(-1) ?? sections[0]))!.name
}
watch(
  () => route.hash,
  (hash) => show(hash),
)
/** The row of sections on a phone is wider than the screen. */
watch(
  current,
  () => {
    const [row, link] = [jump.value, jump.value?.querySelector<HTMLElement>('[aria-current]')]
    if (row && link && row.scrollWidth > row.clientWidth)
      row.scrollLeft = link.offsetLeft - (row.clientWidth - link.offsetWidth) / 2
  },
  { flush: 'post' },
)
// Devices and the state of push arrive later and move the sections.
const grown = new ResizeObserver(() => route.hash && !touched && show(route.hash))
let touched = false
const touch = () => (touched = true)
onMounted(() => {
  show(route.hash)
  const content = page.value?.querySelector('.content')
  if (content) grown.observe(content)
})
onBeforeUnmount(() => grown.disconnect())
function go(name: string) {
  show(`#${name}`)
  void router.replace({ hash: `#${name}` })
}
</script>

<template>
  <div
    ref="page"
    class="page settings"
    @scroll.passive="onScroll"
    @wheel.passive="touch"
    @touchstart.passive="touch"
    @pointerdown.passive="touch"
    @keydown="touch"
  >
    <h1>{{ t('nav.settings') }}</h1>
    <div class="columns">
      <nav ref="jump" class="jump" :aria-label="t('nav.settings')">
        <a
          v-for="item in sections"
          :key="item.name"
          :href="`#${item.name}`"
          :aria-current="current === item.name ? 'true' : undefined"
          :data-testid="`section-${item.name}`"
          @click.prevent="go(item.name)"
          ><component :is="item.icon" :size="19" aria-hidden="true" /> {{ t(`settings.${item.name}`) }}</a
        >
      </nav>
      <div class="content">
        <section v-for="item in sections" :id="item.name" :key="item.name">
          <h2>{{ t(`settings.${item.name}`) }}</h2>
          <component :is="item.component" />
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.page {
  padding-top: 0;
}
.page > * {
  max-width: 980px;
}
h1 {
  padding-top: calc(18px + env(safe-area-inset-top));
}
.columns {
  display: grid;
  grid-template-columns: 210px minmax(0, 1fr);
  gap: 32px;
}
.jump {
  position: sticky;
  top: 0;
  display: grid;
  align-content: start;
  align-self: start;
  gap: 2px;
  padding-block: 18px;
}
.jump a {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 44px;
  padding: 0 14px;
  border-radius: 12px;
  color: var(--soft);
  text-decoration: none;
  white-space: nowrap;
}
.jump a:hover {
  background: var(--hover);
}
.jump [aria-current] {
  background: var(--selected);
  color: var(--selected-text);
  font-weight: 600;
}
section {
  display: grid;
  gap: 14px;
  padding: 24px 0;
  scroll-margin-top: 8px;
}
section + section {
  border-top: 1px solid var(--line);
}
h2 {
  font-size: 1.2em;
}
@media (max-width: 900px) {
  .columns {
    grid-template-columns: minmax(0, 1fr);
    gap: 0;
  }
  .jump {
    z-index: 2;
    display: flex;
    gap: 6px;
    margin-inline: -16px;
    padding: calc(8px + env(safe-area-inset-top)) 16px 8px;
    overflow-x: auto;
    scrollbar-width: none;
    background: var(--surface);
    border-bottom: 1px solid var(--line);
  }
  .jump a {
    flex: none;
    border-radius: 22px;
    background: var(--surface-2);
  }
  .jump [aria-current] {
    background: var(--accent);
    color: var(--on-accent);
  }
  h1 {
    padding-top: calc(14px + env(safe-area-inset-top));
  }
  section {
    scroll-margin-top: calc(64px + env(safe-area-inset-top));
  }
}
</style>
