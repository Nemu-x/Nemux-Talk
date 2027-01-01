<script setup lang="ts">
import { onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue'

/**
 * Plays the voice of one person. It gets the sound only: an element that also holds the
 * picture would start again with every change of the camera.
 */
const props = defineProps<{ stream: MediaStream | null; muted: boolean; sink: string; volume?: number }>()
const emit = defineEmits<{ blocked: [] }>()
const element = useTemplateRef<HTMLAudioElement>('element')
let playing = ''

async function play() {
  const audio = element.value
  if (!audio?.srcObject) return
  try {
    await audio.play()
  } catch (error) {
    // "AbortError" means that a newer stream has taken over, which plays by itself.
    if ((error as DOMException).name === 'NotAllowedError') emit('blocked')
  }
}
function attach() {
  const audio = element.value
  if (!audio) return
  const tracks = props.stream?.getAudioTracks() ?? []
  const ids = tracks.map((track) => track.id).join()
  if (ids === playing) return
  playing = ids
  audio.srcObject = tracks.length ? new MediaStream(tracks) : null
  void play()
}
function route() {
  const audio = element.value
  if (audio && 'setSinkId' in audio) void audio.setSinkId(props.sink).catch(() => undefined)
}
/** Systems pause the sound for a phone call or another app, and do not start it again. */
function paused() {
  if (element.value?.srcObject && !document.hidden) void play()
}
onMounted(() => {
  if (props.sink) route()
  attach()
  document.addEventListener('visibilitychange', paused)
})
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', paused)
  if (element.value) element.value.srcObject = null
})
watch(() => props.stream, attach)
watch(() => props.sink, route)
defineExpose({ play })
</script>

<template>
  <audio ref="element" autoplay :muted="muted" data-testid="remote-audio" />
</template>
