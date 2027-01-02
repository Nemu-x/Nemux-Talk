<script setup lang="ts">
import { t } from '../i18n'
import { vFocusInside } from '../lib/focus'
import { useCall } from '../stores/call'

const call = useCall()
</script>

<template>
  <div class="overlay" @keydown.esc="call.asking = null">
    <div v-focus-inside class="dialog" role="alertdialog" aria-modal="true" :aria-label="t('call.consent')">
      <p>{{ t('call.consent') }}</p>
      <button class="btn primary" @click="call.agree">{{ t('call.agree') }}</button>
      <button class="btn" @click="call.asking = null">{{ t('common.cancel') }}</button>
    </div>
  </div>
</template>
