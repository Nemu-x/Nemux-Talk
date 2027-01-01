<script setup lang="ts">
import { BellRing } from '@lucide/vue'
import { t } from '../i18n'
import { usePush } from '../stores/push'

const push = usePush()
</script>

<template>
  <aside class="offer" :aria-label="t('offer.title')" data-testid="push-offer">
    <BellRing :size="26" aria-hidden="true" />
    <div>
      <strong>{{ t('offer.title') }}</strong>
      <p class="small muted">{{ t(push.support === 'needs-install' ? 'offer.install' : 'offer.text') }}</p>
      <div class="buttons">
        <button
          v-if="push.support === 'ok'"
          class="btn primary"
          :disabled="push.busy"
          data-testid="push-offer-enable"
          @click="push.enable"
        >
          {{ t('offer.enable') }}
        </button>
        <button class="btn" data-testid="push-offer-later" @click="push.dismissOffer">
          {{ t(push.support === 'needs-install' ? 'common.close' : 'offer.later') }}
        </button>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.offer {
  position: fixed;
  z-index: 40;
  inset-inline-end: 16px;
  bottom: calc(env(safe-area-inset-bottom) + 16px);
  display: flex;
  gap: 14px;
  max-width: 380px;
  padding: 16px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 16px;
  box-shadow: 0 10px 30px rgb(0 0 0 / 22%);
}
.offer svg {
  flex: none;
  color: var(--accent);
}
p {
  margin: 4px 0 12px;
}
.buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
@media (max-width: 767px) {
  .offer {
    inset-inline: 12px;
    bottom: calc(env(safe-area-inset-bottom) + 76px);
    max-width: none;
  }
}
</style>
