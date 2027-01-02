<script setup lang="ts">
import { closeWithBack } from '../lib/back'
import { vFocusInside } from '../lib/focus'
import { t } from '../i18n'
import { useUi } from '../stores/ui'

const ui = useUi()
closeWithBack(
  () => ui.question !== null,
  () => ui.answer(false),
)
</script>

<template>
  <div v-if="ui.question" class="overlay top" @click.self="ui.answer(false)" @keydown.esc="ui.answer(false)">
    <div
      v-focus-inside
      class="dialog"
      role="alertdialog"
      aria-modal="true"
      :aria-label="ui.question.title"
      data-testid="question"
    >
      <h2>{{ ui.question.title }}</h2>
      <p v-if="ui.question.text" class="text">{{ ui.question.text }}</p>
      <div class="row end">
        <button class="btn" @click="ui.answer(false)">{{ t('common.cancel') }}</button>
        <button
          class="btn"
          :class="ui.question.danger ? 'danger' : 'primary'"
          data-testid="confirm"
          @click="ui.answer(true)"
        >
          {{ ui.question.confirm }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.top {
  z-index: 70;
}
.text {
  overflow-wrap: anywhere;
}
.end {
  justify-content: flex-end;
}
</style>
