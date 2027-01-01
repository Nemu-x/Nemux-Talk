<script setup lang="ts">
import { Phone, PhoneOff, X } from '@lucide/vue'
import { formatDuration, t } from '../i18n'
import { type FinishedCall, useCall } from '../stores/call'
import AvatarImage from './AvatarImage.vue'

defineProps<{ call: FinishedCall }>()
const store = useCall()
</script>

<template>
  <div
    class="overlay"
    role="status"
    data-testid="call-ended"
    :data-reason="call.reason"
    @click.self="store.closeFinished"
  >
    <div class="dialog">
      <AvatarImage v-if="call.room" :room="call.room" :size="84" />
      <strong class="ellipsis">{{ call.room?.displayName }}</strong>
      <p class="result"><PhoneOff :size="18" aria-hidden="true" /> {{ t(`call.ended.${call.reason}`) }}</p>
      <p v-if="call.seconds" class="muted">{{ formatDuration(call.seconds) }}</p>
      <div class="row">
        <button
          v-if="call.reason !== 'ended'"
          class="btn primary"
          @click="store.join(call.token, { video: false })"
        >
          <Phone :size="17" /> {{ t('call.again') }}
        </button>
        <button class="btn" @click="store.closeFinished"><X :size="17" /> {{ t('common.close') }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.dialog {
  align-items: center;
  width: min(340px, 100%);
  padding: 28px 22px;
  text-align: center;
}
strong {
  max-width: 100%;
  font-size: 1.2em;
}
.result,
.btn {
  display: flex;
  align-items: center;
  gap: 8px;
}
</style>
