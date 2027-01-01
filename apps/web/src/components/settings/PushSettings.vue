<script setup lang="ts">
import { Circle, CircleCheck } from '@lucide/vue'
import { computed, onMounted } from 'vue'
import { formatDateTime, t } from '../../i18n'
import { usePush } from '../../stores/push'

const push = usePush()
onMounted(() => push.refresh())
const when = (value: number | null) => (value ? formatDateTime(value) : t('settings.diag.never'))

/** Each step is known for itself. Permission alone does not mean that anything arrives. */
const pushSteps = computed(() => {
  const { registeredAt, activatedAt, testedAt } = push.diagnostics
  const date = (value: number | null) => (value ? formatDateTime(value) : '')
  return [
    { name: 'worker', done: push.worker === 'active', detail: t(`settings.worker.${push.worker}`) },
    {
      name: 'permission',
      done: push.permission === 'granted',
      detail: t(`settings.permission.${push.permission}`),
    },
    { name: 'created', done: push.subscribed, detail: '' },
    { name: 'registered', done: push.subscribed && registeredAt !== null, detail: date(registeredAt) },
    { name: 'activated', done: push.subscribed && activatedAt !== null, detail: date(activatedAt) },
    { name: 'tested', done: testedAt !== null, detail: date(testedAt) },
  ]
})
const isOn = (event: Event) => (event.target as HTMLInputElement).checked
</script>

<template>
  <div class="option">
    <span
      >{{ t('settings.push') }}<br /><span
        class="small muted"
        data-testid="push-state"
        :data-state="push.state"
        >{{ t(`settings.push.state.${push.state}`) }}</span
      ></span
    >
    <button
      v-if="push.enabled"
      class="btn"
      :disabled="push.busy"
      data-testid="push-disable"
      @click="push.disable"
    >
      {{ t('settings.push.disable') }}
    </button>
    <button
      v-else-if="push.support === 'ok'"
      class="btn primary"
      :disabled="push.busy || push.permission === 'denied'"
      data-testid="push-enable"
      @click="push.enable"
    >
      {{ t('settings.push.enable') }}
    </button>
  </div>
  <p v-if="push.support !== 'ok'" class="muted">{{ t(`settings.push.support.${push.support}`) }}</p>
  <p v-else-if="push.permission === 'denied'" class="muted">{{ t('settings.push.denied') }}</p>

  <label v-for="key in ['preview', 'calls', 'sound', 'group', 'markRead'] as const" :key="key" class="option">
    <span
      >{{ t(`settings.push.${key}`)
      }}<span v-if="key === 'markRead'" class="small muted hint">{{
        t('settings.push.markRead.hint')
      }}</span></span
    >
    <input
      type="checkbox"
      :checked="push.preferences[key]"
      :disabled="push.busy"
      :data-testid="`push-${key}`"
      @change="push.setPreference({ [key]: isOn($event) })"
    />
  </label>

  <h3>{{ t('settings.push.steps') }}</h3>
  <ol class="steps" data-testid="push-steps">
    <li
      v-for="step in pushSteps"
      :key="step.name"
      :class="{ done: step.done }"
      :data-step="step.name"
      :data-done="step.done"
    >
      <component :is="step.done ? CircleCheck : Circle" :size="18" aria-hidden="true" />
      <span>{{ t(`settings.step.${step.name}`) }}</span>
      <span class="muted small">{{ step.detail }}</span>
    </li>
  </ol>
  <p v-if="push.diagnostics.lastError" class="small error">
    {{ t('settings.diag.lastError') }}: {{ push.diagnostics.lastError }}
  </p>
  <p class="small muted">{{ t('settings.diag.lastPush') }}: {{ when(push.diagnostics.lastPushAt) }}</p>
  <div v-if="push.enabled" class="row">
    <button
      class="btn"
      :disabled="push.busy || push.state !== 'active'"
      data-testid="push-test"
      @click="push.test"
    >
      {{ t('settings.push.test') }}
    </button>
    <button class="btn" :disabled="push.busy" data-testid="push-repair" @click="push.repair">
      {{ t('settings.push.repair') }}
    </button>
  </div>
  <p class="small muted">{{ t('settings.push.separate') }}</p>
</template>

<style scoped>
.steps {
  display: grid;
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.steps li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
  color: var(--muted);
}
.hint {
  display: block;
}
.steps .done {
  color: inherit;
}
.steps .done svg {
  color: var(--accent);
}
.error {
  color: var(--danger);
}
</style>
