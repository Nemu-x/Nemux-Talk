<script setup lang="ts">
import { File as FileIcon, Folder } from '@lucide/vue'
import type { FileEntry } from '@nemux/talk-api'
import { onMounted, ref, shallowRef } from 'vue'
import { t } from '../i18n'
import { errorText } from '../lib/errors'
import { vFocusInside } from '../lib/focus'
import { services } from '../lib/services'

const emit = defineEmits<{ pick: [path: string]; close: [] }>()
const folder = ref('')
const entries = shallowRef<FileEntry[]>([])
const error = shallowRef<unknown>(null)
const loading = ref(false)

async function open(path: string) {
  loading.value = true
  error.value = null
  try {
    const list = await services().files.list(path)
    entries.value = list.sort(
      (a, b) => Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name),
    )
    folder.value = path
  } catch (reason) {
    error.value = reason
  } finally {
    loading.value = false
  }
}
onMounted(() => open(''))
</script>

<template>
  <div class="overlay" @click.self="emit('close')" @keydown.esc="emit('close')">
    <div v-focus-inside class="dialog" role="dialog" aria-modal="true" :aria-label="t('upload.pick')">
      <h2 class="ellipsis">{{ folder || t('upload.pick') }}</h2>
      <p v-if="error" role="alert">{{ errorText(error) }}</p>
      <p v-else-if="loading" class="muted">{{ t('common.loading') }}</p>
      <button v-if="folder" class="btn" @click="open(folder.split('/').slice(0, -1).join('/'))">
        {{ t('common.back') }}
      </button>
      <ul class="list">
        <li v-for="entry in entries" :key="entry.path">
          <button class="item" @click="entry.directory ? open(entry.path) : emit('pick', `/${entry.path}`)">
            <component :is="entry.directory ? Folder : FileIcon" :size="20" aria-hidden="true" />
            <span class="ellipsis">{{ entry.name }}</span>
          </button>
        </li>
      </ul>
      <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
    </div>
  </div>
</template>
