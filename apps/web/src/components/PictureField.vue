<script setup lang="ts">
import { Camera, X } from '@lucide/vue'
import { onBeforeUnmount, ref, useTemplateRef, watch } from 'vue'
import { t } from '../i18n'
import { squarePicture } from '../lib/picture'
import { useUi } from '../stores/ui'
import EmojiPicker from './EmojiPicker.vue'

/** A picture or an emoji for a conversation. Nothing is sent from here. */
const picture = defineModel<Blob | null>('picture', { required: true })
const emoji = defineModel<string>('emoji', { required: true })
const color = defineModel<string>('color', { required: true })
const COLORS = ['2f6bff', '0f8a5f', 'b3541e', '8a4bd0', 'b8336a', '4b5b70']
const open = ref(false)
const source = ref('')
const input = useTemplateRef<HTMLInputElement>('input')

function forget() {
  if (source.value) URL.revokeObjectURL(source.value)
  source.value = ''
}
watch(picture, (value) => {
  forget()
  if (value) source.value = URL.createObjectURL(value)
})
onBeforeUnmount(forget)

async function choose(event: Event) {
  const field = event.target as HTMLInputElement
  const file = field.files?.[0]
  field.value = ''
  if (!file) return
  try {
    picture.value = await squarePicture(file)
    emoji.value = ''
    open.value = false
  } catch {
    useUi().toast(t('create.badPicture'), 'error')
  }
}
function clear() {
  picture.value = null
  emoji.value = ''
}
</script>

<template>
  <div class="picture">
    <button
      type="button"
      class="face"
      :style="emoji ? { background: `#${color}` } : undefined"
      :aria-label="t('create.picture')"
      :aria-expanded="open"
      data-testid="picture"
      @click="open = !open"
    >
      <img v-if="source" :src="source" alt="" />
      <span v-else-if="emoji" class="emoji">{{ emoji }}</span>
      <Camera v-else :size="23" aria-hidden="true" />
    </button>
    <input
      ref="input"
      type="file"
      accept="image/png,image/jpeg,image/webp"
      hidden
      data-testid="picture-file"
      @change="choose"
    />
    <div v-if="open" class="choices">
      <div class="row">
        <button type="button" class="btn grow" @click="input?.click()">{{ t('create.fromDevice') }}</button>
        <button
          v-if="picture || emoji"
          type="button"
          class="icon-btn"
          :aria-label="t('create.removePicture')"
          @click="clear"
        >
          <X :size="18" />
        </button>
      </div>
      <div class="colors" role="radiogroup" :aria-label="t('create.color')">
        <button
          v-for="(item, index) in COLORS"
          :key="item"
          type="button"
          role="radio"
          :aria-checked="item === color"
          :aria-label="t('create.colorNumber', { number: index + 1 })"
          :style="{ background: `#${item}` }"
          @click="color = item"
        />
      </div>
      <EmojiPicker @pick="((emoji = $event), (picture = null))" />
    </div>
  </div>
</template>

<style scoped>
.picture {
  display: contents;
}
.face {
  display: grid;
  place-items: center;
  flex: none;
  width: 58px;
  height: 58px;
  overflow: hidden;
  border-radius: 50%;
  color: var(--soft);
  background: var(--surface-2);
}
.face img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.emoji {
  font-size: 28px;
}
.choices {
  order: 9;
  flex-basis: 100%;
  display: grid;
  gap: 10px;
}
.colors {
  display: flex;
  gap: 6px;
}
.colors button {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  border: 3px solid var(--surface);
}
.colors [aria-checked='true'] {
  border-color: var(--text);
}
</style>
