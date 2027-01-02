<script setup lang="ts">
import { Check, Globe, Link, Lock } from '@lucide/vue'
import { computed } from 'vue'
import { t } from '../i18n'
import { services } from '../lib/services'
import type { Access } from '../stores/create'

const model = defineModel<Access>({ required: true })
const icons = { closed: Lock, link: Link, open: Globe }
const choices = computed(() =>
  (['closed', 'link', 'open'] as const).filter(
    (name) => name !== 'open' || services().capabilities.has('listable-rooms'),
  ),
)
</script>

<template>
  <div role="radiogroup" :aria-label="t('access.title')">
    <button
      v-for="name in choices"
      :key="name"
      type="button"
      class="item"
      role="radio"
      :aria-checked="model === name"
      :data-testid="`access-${name}`"
      @click="model = name"
    >
      <component :is="icons[name]" :size="20" aria-hidden="true" />
      <span class="grow">
        <strong class="block">{{ t(`access.${name}`) }}</strong>
        <span class="small muted block">{{ t(`access.${name}.hint`) }}</span>
      </span>
      <span class="tick" :class="{ on: model === name }"><Check v-if="model === name" :size="16" /></span>
    </button>
  </div>
</template>
