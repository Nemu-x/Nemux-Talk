<script setup lang="ts">
import { Download, X } from '@lucide/vue'
import type { RichObject } from '@nemux/shared'
import { computed, onMounted, useTemplateRef } from 'vue'
import { t } from '../i18n'
import { filePreview, fileUrl } from '../lib/urls'

const props = defineProps<{ file: RichObject }>()
const emit = defineEmits<{ close: [] }>()
const url = computed(() => fileUrl(props.file))
const video = computed(() => props.file.mimetype?.startsWith('video/') ?? false)
const closeButton = useTemplateRef<HTMLButtonElement>('closeButton')
onMounted(() => closeButton.value?.focus())
</script>

<template>
  <div
    class="overlay viewer"
    role="dialog"
    aria-modal="true"
    :aria-label="file.name"
    @click.self="emit('close')"
    @keydown.esc="emit('close')"
  >
    <div class="bar">
      <span class="grow ellipsis">{{ file.name }}</span>
      <a v-if="url" class="icon-btn" :href="url" :download="file.name" :aria-label="file.name"
        ><Download :size="20"
      /></a>
      <button ref="closeButton" class="icon-btn" :aria-label="t('common.close')" @click="emit('close')">
        <X :size="22" />
      </button>
    </div>
    <video v-if="video && url" :src="url" controls playsinline />
    <!-- The server-side preview is used, so an untrusted original is never rendered as a document. -->
    <img v-else :src="filePreview(file, 2048)" :alt="file.name" />
  </div>
</template>

<style scoped>
.viewer {
  color: #fff;
  background: rgb(0 0 0 / 90%);
}
.bar {
  position: absolute;
  top: env(safe-area-inset-top);
  inset-inline: 0;
  display: flex;
  align-items: center;
  padding: 8px 16px;
}
.bar .icon-btn:hover {
  background: rgb(255 255 255 / 15%);
}
a {
  color: inherit;
}
img,
video {
  max-width: 100%;
  max-height: 84dvh;
}
</style>
