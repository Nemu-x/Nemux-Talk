<script setup lang="ts">
import { computed, shallowRef } from 'vue'
import { t } from '../../i18n'
import { type Report, report } from '../../lib/diagnostics'
import { errorText } from '../../lib/errors'
import { useUi } from '../../stores/ui'

const ui = useUi()

async function attempt(action: () => Promise<unknown>) {
  try {
    await action()
  } catch (error) {
    ui.toast(errorText(error), 'error')
  }
}

const diagnostics = shallowRef<Report | null>(null)
const diagnosticsText = computed(() => JSON.stringify(diagnostics.value, null, 2))
const createReport = () => attempt(async () => (diagnostics.value = await report()))
const copyReport = () =>
  attempt(async () => {
    await navigator.clipboard.writeText(diagnosticsText.value)
    ui.toast(t('settings.diagnostics.copied'))
  })
</script>

<template>
  <p class="small muted">{{ t('settings.diagnostics.hint') }}</p>
  <div class="row">
    <button class="btn" data-testid="create-report" @click="createReport">
      {{ t('settings.diagnostics.create') }}
    </button>
    <button v-if="diagnostics" class="btn" @click="copyReport">{{ t('action.copy') }}</button>
  </div>
  <pre v-if="diagnostics" class="small" data-testid="report">{{ diagnosticsText }}</pre>
</template>

<style scoped>
pre {
  max-height: 420px;
  margin: 0;
  padding: 12px;
  overflow: auto;
  border-radius: var(--radius);
  background: var(--surface-2);
}
</style>
