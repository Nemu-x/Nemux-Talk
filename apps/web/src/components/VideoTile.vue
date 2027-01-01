<script setup lang="ts">
import { Hand, MicOff } from '@lucide/vue'
import { onMounted, useTemplateRef, watch } from 'vue'
import AvatarImage from './AvatarImage.vue'

const props = withDefaults(
  defineProps<{
    stream: MediaStream | null
    name: string
    userId?: string | null
    video: boolean
    audio?: boolean
    speaking?: boolean
    hand?: boolean
    mirrored?: boolean
    contain?: boolean
  }>(),
  { userId: null, audio: true },
)
// Sound is played by a separate element, so hiding a tile never silences anybody.
const element = useTemplateRef<HTMLVideoElement>('element')
function attach() {
  if (element.value && element.value.srcObject !== props.stream) element.value.srcObject = props.stream
}
onMounted(attach)
watch(() => props.stream, attach)
</script>

<template>
  <figure :class="{ speaking }" data-testid="tile">
    <video v-show="video && stream" ref="element" autoplay playsinline muted :class="{ mirrored, contain }" />
    <AvatarImage v-if="!video || !stream" :user-id="userId" :name="name" :size="84" />
    <figcaption>
      <MicOff v-if="!audio" :size="15" /><Hand v-if="hand" :size="15" />
      <span class="ellipsis">{{ name }}</span> <slot />
    </figcaption>
  </figure>
</template>

<style scoped>
figure {
  position: relative;
  display: grid;
  place-items: center;
  min-width: 0;
  min-height: 0;
  margin: 0;
  overflow: hidden;
  border-radius: 16px;
  background: var(--call-raised);
  box-shadow: inset 0 0 0 1px rgb(255 255 255 / 8%);
}
figure.speaking {
  outline: 3px solid var(--accent);
}
video {
  position: absolute;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
video.contain {
  object-fit: contain;
}
video.mirrored {
  transform: scaleX(-1);
}
figcaption {
  position: absolute;
  bottom: 8px;
  inset-inline-start: 8px;
  display: flex;
  align-items: center;
  gap: 6px;
  max-width: calc(100% - 16px);
  padding: 3px 10px;
  border-radius: 10px;
  background: rgb(0 0 0 / 55%);
}
</style>
