<script setup lang="ts" generic="T extends string">
import { t } from '../../i18n'

/** A few choices next to each other. The keyboard moves between them as in every group of radio buttons. */
defineProps<{ modelValue: T; label: string; name: string; options: readonly T[] }>()
const emit = defineEmits<{ 'update:modelValue': [value: T] }>()
</script>

<template>
  <div class="option" role="radiogroup" :aria-label="label">
    <span aria-hidden="true">{{ label }}</span>
    <span class="choices">
      <label v-for="option in options" :key="option">
        <input
          type="radio"
          :name="name"
          :checked="modelValue === option"
          :data-testid="`${name}-${option}`"
          @change="emit('update:modelValue', option)"
        />
        <span>{{ t(`settings.choice.${option}`) }}</span>
      </label>
    </span>
  </div>
</template>

<style scoped>
.option {
  flex-wrap: wrap;
}
.choices {
  display: flex;
  flex-wrap: wrap;
  gap: 2px;
  padding: 3px;
  border-radius: 14px;
  background: var(--surface-2);
}
label {
  position: relative;
  display: block;
}
input {
  position: absolute;
  inset: 0;
  margin: 0;
  opacity: 0;
  cursor: pointer;
}
label > span {
  display: grid;
  place-items: center;
  min-height: 40px;
  padding: 0 14px;
  border-radius: 11px;
}
input:checked + span {
  background: var(--accent);
  color: var(--on-accent);
}
input:focus-visible + span {
  outline: 2px solid var(--link);
  outline-offset: 1px;
}
</style>
