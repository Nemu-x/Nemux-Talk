<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router'
import RoomPicker from '../components/RoomPicker.vue'
import { t } from '../i18n'
import { useUi } from '../stores/ui'

const route = useRoute()
const router = useRouter()
const ui = useUi()
const text = ['title', 'text', 'url']
  .map((name) => route.query[name])
  .filter((value): value is string => typeof value === 'string' && value !== '')
  .join('\n')
  .slice(0, 32_000)

/** The text is put into the input field and sent only when the user says so. */
function pick(token: string) {
  ui.sharedText = text
  void router.replace({ name: 'chat', params: { token } })
}
</script>

<template>
  <RoomPicker :title="t('share.title')" @pick="pick" @close="router.replace({ name: 'chats' })" />
</template>
