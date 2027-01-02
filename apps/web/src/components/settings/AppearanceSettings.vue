<script setup lang="ts">
import { BRAND_THEMES } from '@nemux/auth'
import { Check, Palette, Pipette } from '@lucide/vue'
import { computed, ref } from 'vue'
import { languages, t } from '../../i18n'
import { fillOf } from '../../lib/theme'
import { AVATARS, BUBBLES, DENSITIES, useSettings, WALLPAPERS } from '../../stores/settings'
import ChoiceRow from './ChoiceRow.vue'
import ColorPicker from './ColorPicker.vue'
import ThemePreview from './ThemePreview.vue'

const settings = useSettings()
const languageName = (code: string) => new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? code

/** The choice of the organisation comes first, as long as nobody has chosen anything. */
const themes = computed(() =>
  ['default', ...BRAND_THEMES].map((name) => ({
    name,
    look: settings.look(name === 'default' ? settings.brandTheme : name),
  })),
)

const SWATCHES = [
  '#2f6bff', '#0c8ce9', '#0c8599', '#12805c', '#4f8a10', '#b7791f', '#e8590c', '#d6336c', '#a855f7', '#7048e8',
  '#5c6b7a',
] // prettier-ignore
const custom = ref(false)
const known = computed(() => [...new Set([...settings.brandAccents, ...SWATCHES])])
const isCustom = computed(
  () =>
    custom.value ||
    (settings.values.accent !== '' &&
      settings.values.accent !== 'theme' &&
      !known.value.includes(settings.values.accent)),
)
/** Without an accent of the organisation both would be the same. */
const hasBrandAccent = computed(
  () => settings.look('dark')['--accent'] !== settings.look('dark', 'theme')['--accent'],
)
function pick(color: string) {
  settings.values.accent = color
  custom.value = false
}
function openPicker() {
  if (!isCustom.value && !settings.values.accent.startsWith('#')) settings.values.accent = settings.accent
  custom.value = true
}
function reset() {
  settings.resetAppearance()
  custom.value = false
}
</script>

<template>
  <p v-if="settings.enforced" class="muted">{{ t('settings.theme.enforced') }}</p>
  <template v-else>
    <fieldset>
      <legend>{{ t('settings.theme') }}</legend>
      <div class="gallery" data-testid="themes">
        <label v-for="item in themes" :key="item.name" class="theme">
          <input
            v-model="settings.values.theme"
            type="radio"
            name="theme"
            :value="item.name"
            :data-testid="`theme-${item.name}`"
          />
          <span class="card">
            <ThemePreview :look="item.look" />
            <span class="name">
              <span class="ellipsis grow">{{ t(`settings.theme.${item.name}`) }}</span>
              <Check v-if="settings.values.theme === item.name" :size="17" aria-hidden="true" />
            </span>
          </span>
        </label>
      </div>
    </fieldset>

    <fieldset>
      <legend>{{ t('settings.accent') }}</legend>
      <div class="swatches" data-testid="accents">
        <button
          class="chip"
          :aria-pressed="settings.values.accent === '' && !custom"
          data-testid="accent-default"
          @click="pick('')"
        >
          <Palette :size="16" aria-hidden="true" />
          {{ t(hasBrandAccent ? 'settings.accent.organisation' : 'settings.accent.theme') }}
        </button>
        <button
          v-if="hasBrandAccent"
          class="chip"
          :aria-pressed="settings.values.accent === 'theme'"
          data-testid="accent-theme"
          @click="pick('theme')"
        >
          {{ t('settings.accent.theme') }}
        </button>
        <button
          v-for="color in known"
          :key="color"
          class="swatch"
          :style="{ background: fillOf(color).fill, color: fillOf(color).on }"
          :aria-label="t('settings.accent.color', { color })"
          :aria-pressed="settings.values.accent === color && !custom"
          :data-testid="`accent-${color.slice(1)}`"
          @click="pick(color)"
        >
          <Check v-if="settings.values.accent === color && !custom" :size="18" />
        </button>
        <button class="chip" :aria-pressed="isCustom" data-testid="accent-custom" @click="openPicker">
          <Pipette :size="16" aria-hidden="true" /> {{ t('settings.accent.custom') }}
        </button>
      </div>
      <ColorPicker
        v-if="isCustom && settings.values.accent.startsWith('#')"
        v-model="settings.values.accent"
        :background="settings.colors['--surface']!"
      />
    </fieldset>
    <ChoiceRow
      v-model="settings.values.wallpaper"
      :label="t('settings.wallpaper')"
      name="wallpaper"
      :options="WALLPAPERS"
    />
  </template>

  <label class="option"
    ><span>{{ t('settings.fontSize') }}</span
    ><input
      v-model.number="settings.values.fontSize"
      type="range"
      min="12"
      max="22"
      :aria-valuetext="`${settings.values.fontSize} px`"
  /></label>
  <ChoiceRow
    v-model="settings.values.density"
    :label="t('settings.density')"
    name="density"
    :options="DENSITIES"
  />
  <ChoiceRow
    v-model="settings.values.bubbles"
    :label="t('settings.bubbles')"
    name="bubbles"
    :options="BUBBLES"
  />
  <ChoiceRow
    v-model="settings.values.avatars"
    :label="t('settings.avatars')"
    name="avatars"
    :options="AVATARS"
  />
  <label class="option"
    ><span>{{ t('settings.grouping') }}</span
    ><input v-model="settings.values.grouping" type="checkbox"
  /></label>
  <label class="option"
    ><span>{{ t('settings.motion') }}</span
    ><input v-model="settings.values.reducedMotion" type="checkbox"
  /></label>
  <button class="btn" data-testid="reset-appearance" @click="reset">
    {{ t('settings.appearance.reset') }}
  </button>

  <label class="option"
    ><span>{{ t('settings.language') }}</span>
    <select v-model="settings.values.language" class="field" data-testid="language">
      <option value="auto">{{ t('settings.language.auto') }}</option>
      <option v-for="code in languages" :key="code" :value="code">{{ languageName(code) }}</option>
    </select>
  </label>
  <label class="option"
    ><span>{{ t('settings.hourCycle') }}</span>
    <select v-model="settings.values.hourCycle" class="field">
      <option v-for="name in ['auto', 'h23', 'h12']" :key="name" :value="name">
        {{ t(`settings.hourCycle.${name}`) }}
      </option>
    </select>
  </label>
</template>

<style scoped>
fieldset {
  display: grid;
  gap: 12px;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}
legend {
  margin-bottom: 10px;
  padding: 0;
  font-weight: 600;
}
.gallery {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(190px, calc(50% - 6px)), 1fr));
  gap: 12px;
}
.theme {
  position: relative;
  min-width: 0;
  cursor: pointer;
}
.theme input {
  position: absolute;
  inset: 0;
  margin: 0;
  opacity: 0;
  cursor: pointer;
}
.card {
  display: grid;
  gap: 8px;
  padding: 6px 6px 8px;
  border: 2px solid var(--line);
  border-radius: 16px;
  background: var(--surface-2);
}
.theme:hover .card {
  border-color: var(--muted);
}
.theme input:checked + .card {
  border-color: var(--accent);
}
.theme input:focus-visible + .card {
  outline: 2px solid var(--link);
  outline-offset: 2px;
}
.name {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 20px;
  padding: 0 4px;
  font-size: 0.92em;
}
.name svg {
  color: var(--link);
}
.swatches {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
.swatch {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border: 3px solid var(--surface);
  border-radius: 50%;
  box-shadow: 0 0 0 1px var(--line);
}
.swatch[aria-pressed='true'] {
  box-shadow: 0 0 0 2px var(--link);
}
.chip {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  padding: 0 14px;
  border: 1px solid var(--line);
  border-radius: 22px;
  background: var(--surface-2);
}
.chip[aria-pressed='true'] {
  color: inherit;
  border-color: var(--accent);
  box-shadow: inset 0 0 0 1px var(--accent);
}
</style>
