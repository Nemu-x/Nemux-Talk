<script setup lang="ts">
import { Check, TriangleAlert } from '@lucide/vue'
import { computed, ref, useTemplateRef, watch } from 'vue'
import { t } from '../../i18n'
import { contrast, fillOf, fromHsv, HEX, type Hsv, type Rgb, toHex, toHsv, toRgb } from '../../lib/theme'

/** Works with a mouse, with fingers, with the keyboard, and by typing numbers. */
const props = defineProps<{ modelValue: string; background: string }>()
const emit = defineEmits<{ 'update:modelValue': [color: string] }>()

// Kept apart from the colour, because black and grey have no hue and it would jump to red.
const hsv = ref<Hsv>(toHsv(props.modelValue))
const typed = ref(props.modelValue)
watch(
  () => props.modelValue,
  (color) => {
    typed.value = color
    if (fromHsv(hsv.value) !== color.toLowerCase()) hsv.value = toHsv(color)
  },
)
const color = computed(() => fromHsv(hsv.value))
const rgb = computed(() => toRgb(props.modelValue))
function set(value: Hsv) {
  hsv.value = value
  emit('update:modelValue', fromHsv(value))
}

// --- saturation from left to right, brightness from bottom to top
const area = useTemplateRef<HTMLElement>('area')
function drag(event: PointerEvent) {
  const element = area.value
  if (!element || (event.type === 'pointermove' && !element.hasPointerCapture(event.pointerId))) return
  if (event.type === 'pointerdown') element.setPointerCapture(event.pointerId)
  const box = element.getBoundingClientRect()
  const clamp = (value: number) => Math.min(1, Math.max(0, value))
  set([
    hsv.value[0],
    clamp((event.clientX - box.left) / box.width),
    1 - clamp((event.clientY - box.top) / box.height),
  ])
}
function move(event: KeyboardEvent) {
  const step = event.shiftKey ? 0.1 : 0.02
  const [x, y] = {
    ArrowLeft: [-step, 0],
    ArrowRight: [step, 0],
    ArrowUp: [0, step],
    ArrowDown: [0, -step],
  }[event.key] ?? [0, 0]
  if (!x && !y) return
  event.preventDefault()
  const [hue, saturation, value] = hsv.value
  set([hue, Math.min(1, Math.max(0, saturation + x!)), Math.min(1, Math.max(0, value + y!))])
}

// --- numbers
const valid = computed(() => HEX.test(typed.value))
function type(event: Event) {
  const text = (event.target as HTMLInputElement).value.trim()
  typed.value = text && !text.startsWith('#') ? `#${text}` : text
  if (HEX.test(typed.value)) emit('update:modelValue', typed.value.toLowerCase())
}
function setChannel(index: number, event: Event) {
  const next = [...rgb.value] as Rgb
  next[index] = Number((event.target as HTMLInputElement).value) || 0
  emit('update:modelValue', toHex(next))
}

const button = computed(() => fillOf(props.modelValue))
/** How well the plain colour can be seen next to the surface. Text in it is adapted anyway. */
const visible = computed(() => contrast(props.modelValue, props.background))
const percent = (value: number) => Math.round(value * 100)
</script>

<template>
  <div class="picker" data-testid="color-picker">
    <div
      ref="area"
      class="area"
      role="slider"
      tabindex="0"
      :aria-label="t('settings.color.area')"
      :aria-valuenow="percent(hsv[1])"
      :aria-valuetext="
        t('settings.color.value', { saturation: percent(hsv[1]), brightness: percent(hsv[2]) })
      "
      data-testid="color-area"
      :style="{ backgroundColor: fromHsv([hsv[0], 1, 1]) }"
      @pointerdown="drag"
      @pointermove="drag"
      @keydown="move"
    >
      <span
        class="thumb"
        :style="{ left: `${hsv[1] * 100}%`, top: `${(1 - hsv[2]) * 100}%`, backgroundColor: color }"
      />
    </div>
    <input
      class="hue"
      type="range"
      min="0"
      max="359"
      :value="Math.round(hsv[0])"
      :aria-label="t('settings.color.hue')"
      data-testid="color-hue"
      @input="set([Number(($event.target as HTMLInputElement).value), hsv[1], hsv[2]])"
    />
    <div class="numbers">
      <label class="hex"
        ><span class="small muted">HEX</span
        ><input
          class="field"
          :value="typed"
          maxlength="7"
          spellcheck="false"
          autocomplete="off"
          :aria-invalid="!valid"
          data-testid="color-hex"
          @input="type"
      /></label>
      <label v-for="(name, index) in ['R', 'G', 'B']" :key="name"
        ><span class="small muted">{{ name }}</span
        ><input
          class="field"
          type="number"
          min="0"
          max="255"
          :value="rgb[index]"
          @change="setChannel(index, $event)"
      /></label>
    </div>
    <p v-if="!valid" class="small error" role="alert">{{ t('settings.color.invalid') }}</p>
    <div class="result">
      <span class="sample" :style="{ background: button.fill, color: button.on }">{{
        t('settings.color.sample')
      }}</span>
      <p class="small" role="status" data-testid="color-contrast" :data-good="visible >= 3">
        <component :is="visible >= 3 ? Check : TriangleAlert" :size="16" aria-hidden="true" />
        {{
          t(visible >= 3 ? 'settings.color.good' : 'settings.color.adapted', { ratio: visible.toFixed(1) })
        }}
      </p>
    </div>
  </div>
</template>

<style scoped>
.picker {
  display: grid;
  gap: 12px;
  width: min(360px, 100%);
}
.area {
  position: relative;
  height: 170px;
  border-radius: 12px;
  cursor: crosshair;
  touch-action: none;
  background-image: linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent);
}
.thumb {
  position: absolute;
  width: 24px;
  height: 24px;
  margin: -12px;
  border: 3px solid #fff;
  border-radius: 50%;
  box-shadow: 0 0 0 1px rgb(0 0 0 / 60%);
  pointer-events: none;
}
.hue {
  width: 100%;
  height: 32px;
  margin: 0;
  appearance: none;
  border-radius: 16px;
  background: content-box
    linear-gradient(to right, #f00, #ff0 17%, #0f0 33%, #0ff 50%, #00f 67%, #f0f 83%, #f00);
  background-size: 100% 14px;
  background-position: center;
  background-repeat: no-repeat;
}
.hue::-webkit-slider-thumb {
  width: 24px;
  height: 24px;
  appearance: none;
  border: 3px solid #fff;
  border-radius: 50%;
  background: transparent;
  box-shadow: 0 0 0 1px rgb(0 0 0 / 60%);
}
.hue::-moz-range-thumb {
  width: 18px;
  height: 18px;
  border: 3px solid #fff;
  border-radius: 50%;
  background: transparent;
  box-shadow: 0 0 0 1px rgb(0 0 0 / 60%);
}
.numbers {
  display: grid;
  grid-template-columns: 1.6fr repeat(3, 1fr);
  gap: 8px;
}
.numbers label {
  display: grid;
  gap: 2px;
}
.numbers .field {
  padding-inline: 10px;
}
.numbers [type='number'] {
  appearance: textfield;
}
.error {
  color: var(--danger);
}
.result {
  display: flex;
  align-items: center;
  gap: 12px;
}
.sample {
  flex: none;
  padding: 8px 16px;
  border-radius: 10px;
}
.result p {
  display: flex;
  align-items: center;
  gap: 6px;
}
.result svg {
  flex: none;
}
</style>
