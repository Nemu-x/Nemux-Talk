<script setup lang="ts">
import { Camera, Cloud, FileUp, Mic, Paperclip, Send, Smile, Square, X } from '@lucide/vue'
import type { ChatMessage, MentionSuggestion } from '@nemux/shared'
import { nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import { formatDuration, t } from '../i18n'
import { closeWithBack } from '../lib/back'
import { errorText } from '../lib/errors'
import { previewText } from '../lib/markdown'
import { services } from '../lib/services'
import { convertToWav } from '../lib/wav'
import { createReferenceId, useChat } from '../stores/chat'
import { useRealtime } from '../stores/realtime'
import { useUi } from '../stores/ui'
import EmojiPicker from './EmojiPicker.vue'
import FilePicker from './FilePicker.vue'

const props = defineProps<{ replyTo: ChatMessage | null; editing: ChatMessage | null }>()
const emit = defineEmits<{ done: [] }>()
const chat = useChat()
const realtime = useRealtime()
const ui = useUi()
const input = useTemplateRef<HTMLTextAreaElement>('input')
const picker = useTemplateRef<HTMLInputElement>('picker')
const photo = useTemplateRef<HTMLInputElement>('photo')
const root = useTemplateRef<HTMLElement>('root')
/** Only phones open the camera from a file field. */
const hasCamera = matchMedia('(pointer: coarse)').matches
const text = ref('')
const panel = ref<'emoji' | 'attach' | 'files' | null>(null)
closeWithBack(
  () => panel.value !== null,
  () => (panel.value = null),
)
const outside = (event: Event) => {
  if (panel.value && panel.value !== 'files' && !root.value?.contains(event.target as Node))
    panel.value = null
}
onMounted(() => document.addEventListener('pointerdown', outside))
onBeforeUnmount(() => document.removeEventListener('pointerdown', outside))
const suggestions = ref<MentionSuggestion[]>([])
const selected = ref(0)
const canAttach = services().files.allowed
/** Drafts stay in memory on purpose: unsent text is not written to the device. */
const drafts = new Map<string, string>()

watch(
  () => chat.token,
  (next, previous) => {
    if (previous) drafts.set(previous, text.value)
    text.value = ui.sharedText || (drafts.get(next) ?? '')
    ui.sharedText = ''
  },
  { immediate: true },
)
watch(
  () => props.editing,
  (message) => {
    if (message) text.value = message.message
    void nextTick(() => input.value?.focus())
  },
)
watch(
  () => props.replyTo,
  (message) => message && input.value?.focus(),
)
watch(text, () =>
  nextTick(() => {
    if (!input.value) return
    input.value.style.height = 'auto'
    input.value.style.height = `${Math.min(input.value.scrollHeight, 180)}px`
  }),
)

// --- typing and mentions
let typingTimer: ReturnType<typeof setTimeout> | undefined
let lastTyping = 0
let lookup = 0
function stopTyping() {
  clearTimeout(typingTimer)
  if (lastTyping) realtime.sendTyping(false)
  lastTyping = 0
}
async function onInput() {
  if (Date.now() - lastTyping > 8000) {
    lastTyping = Date.now()
    realtime.sendTyping(true)
  }
  clearTimeout(typingTimer)
  typingTimer = setTimeout(stopTyping, 5000)

  const current = ++lookup
  const term = mentionTerm()
  if (term === null) {
    suggestions.value = []
    return
  }
  await new Promise((resolve) => setTimeout(resolve, 200))
  if (current !== lookup) return
  const found = await services()
    .api.mentions(chat.token, term)
    .catch(() => [])
  if (current !== lookup) return
  suggestions.value = found
  selected.value = 0
}
function mentionTerm(): string | null {
  const before = text.value.slice(0, input.value?.selectionStart ?? 0)
  return /(?:^|\s)@([^\s@]{0,40})$/.exec(before)?.[1] ?? null
}
function insert(value: string, replace = 0) {
  const position = input.value?.selectionStart ?? text.value.length
  text.value = text.value.slice(0, position - replace) + value + text.value.slice(position)
  void nextTick(() => {
    // The panel stays open for more, and a focus would bring up the keyboard of a phone.
    if (panel.value !== 'emoji') input.value?.focus()
    input.value?.setSelectionRange(position - replace + value.length, position - replace + value.length)
  })
}
function pickMention(item: MentionSuggestion) {
  const id = item.mentionId ?? item.id
  insert(`@"${id}" `, (mentionTerm()?.length ?? 0) + 1)
  suggestions.value = []
}

// --- sending
async function submit() {
  const value = text.value.trim()
  if (!value) return
  if (value.length > services().capabilities.maxMessageLength) {
    ui.toast(t('chat.tooLong'), 'error')
    return
  }
  stopTyping()
  panel.value = null
  const { editing, replyTo } = props
  text.value = ''
  emit('done')
  if (editing) {
    await chat.edit(editing, value).catch((error) => {
      text.value = value
      ui.toast(errorText(error), 'error')
    })
  } else {
    await chat.send(value, replyTo?.id)
  }
}
function onKey(event: KeyboardEvent) {
  if (event.isComposing) return
  if (suggestions.value.length) {
    const count = suggestions.value.length
    if (event.key === 'ArrowDown') selected.value = (selected.value + 1) % count
    else if (event.key === 'ArrowUp') selected.value = (selected.value + count - 1) % count
    else if (event.key === 'Enter' || event.key === 'Tab') pickMention(suggestions.value[selected.value]!)
    else if (event.key === 'Escape') suggestions.value = []
    else return
    event.preventDefault()
    return
  }
  if (event.key === 'Escape') {
    if (props.editing) text.value = ''
    emit('done')
  }
  // On touch keyboards Enter makes a new line.
  if (event.key === 'Enter' && !event.shiftKey && matchMedia('(hover: hover)').matches) {
    event.preventDefault()
    void submit()
  }
}

// --- attachments
function addFiles(files: Iterable<File>) {
  if (!canAttach) {
    ui.toast(t('upload.disabled'), 'error')
    return
  }
  for (const file of files) void chat.upload(file, file.name)
}
function onPicked(event: Event) {
  const field = event.target as HTMLInputElement
  addFiles(field.files ?? [])
  field.value = ''
  panel.value = null
}
function onPaste(event: ClipboardEvent) {
  const files = event.clipboardData?.files
  if (!files?.length) return
  event.preventDefault()
  addFiles(files)
}
async function shareExisting(path: string) {
  panel.value = null
  await services()
    .files.shareExisting(path, chat.token, createReferenceId())
    .catch((error) => ui.toast(errorText(error), 'error'))
}

// --- voice
const recorder = ref<MediaRecorder | null>(null)
const seconds = ref(0)
let ticker: ReturnType<typeof setInterval> | undefined
let keep = true
async function record() {
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  } catch {
    ui.toast(t('call.media.denied', { device: t('call.device.audio') }), 'error')
    return
  }
  const instance = new MediaRecorder(stream)
  const parts: Blob[] = []
  keep = true
  seconds.value = 0
  instance.ondataavailable = ({ data }) => parts.push(data)
  instance.onstop = async () => {
    clearInterval(ticker)
    stream.getTracks().forEach((track) => track.stop())
    recorder.value = null
    if (!keep || seconds.value < 1) return
    try {
      const wav = await convertToWav(new Blob(parts, { type: instance.mimeType }))
      const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')
      await chat.upload(wav, `voice-${stamp}.wav`, true)
    } catch {
      ui.toast(t('upload.failed'), 'error')
    }
  }
  instance.start()
  recorder.value = instance
  ticker = setInterval(() => seconds.value++, 1000)
}
function stopRecording(send: boolean) {
  keep = send
  recorder.value?.stop()
}
onBeforeUnmount(() => {
  stopTyping()
  stopRecording(false)
})
defineExpose({ addFiles })
</script>

<template>
  <div ref="root" class="composer" @keydown.esc="panel = null">
    <div v-if="replyTo || editing" class="context row">
      <span class="grow small">
        <strong>{{
          editing ? t('chat.editing') : t('chat.replyTo', { name: replyTo?.actorDisplayName ?? '' })
        }}</strong>
        <span class="ellipsis block muted">{{ previewText((editing ?? replyTo)!) }}</span>
      </span>
      <button
        class="icon-btn"
        :aria-label="t('common.cancel')"
        @click="(editing && (text = ''), emit('done'))"
      >
        <X :size="18" />
      </button>
    </div>
    <ul v-if="suggestions.length" class="menu suggestions" role="listbox">
      <li
        v-for="(item, index) in suggestions"
        :key="item.id"
        role="option"
        :aria-selected="index === selected"
      >
        <button @mousedown.prevent="pickMention(item)">{{ item.label }}</button>
      </li>
    </ul>
    <div v-if="panel === 'emoji'" class="menu wide"><EmojiPicker @pick="insert($event)" /></div>
    <div v-if="panel === 'attach'" class="menu">
      <button v-if="hasCamera" @click="photo?.click()">
        <Camera :size="20" aria-hidden="true" /> {{ t('chat.fromCamera') }}
      </button>
      <button @click="picker?.click()">
        <FileUp :size="20" aria-hidden="true" /> {{ t('chat.fromDevice') }}
      </button>
      <button @click="panel = 'files'">
        <Cloud :size="20" aria-hidden="true" /> {{ t('chat.fromFiles') }}
      </button>
    </div>
    <FilePicker v-if="panel === 'files'" @pick="shareExisting" @close="panel = null" />
    <input ref="picker" type="file" multiple hidden data-testid="file-input" @change="onPicked" />
    <input ref="photo" type="file" accept="image/*" capture="environment" hidden @change="onPicked" />

    <div v-if="recorder" class="bar">
      <button class="icon-btn" :aria-label="t('common.cancel')" @click="stopRecording(false)">
        <X :size="20" />
      </button>
      <span class="grow" role="timer">● {{ formatDuration(seconds) }}</span>
      <button class="icon-btn send" :aria-label="t('chat.stopVoice')" @click="stopRecording(true)">
        <Square :size="18" />
      </button>
    </div>
    <form v-else class="bar" @submit.prevent="submit">
      <button
        v-if="canAttach"
        type="button"
        class="icon-btn"
        :aria-label="t('chat.attach')"
        :aria-expanded="panel === 'attach'"
        data-testid="attach"
        @click="panel = panel === 'attach' ? null : 'attach'"
      >
        <Paperclip :size="21" />
      </button>
      <textarea
        ref="input"
        v-model="text"
        rows="1"
        dir="auto"
        :placeholder="t('chat.write')"
        :aria-label="t('chat.write')"
        data-testid="composer"
        @input="onInput"
        @keydown="onKey"
        @paste="onPaste"
        @focus="panel = null"
      />
      <button
        type="button"
        class="icon-btn"
        :aria-label="t('chat.emoji')"
        :aria-expanded="panel === 'emoji'"
        data-testid="emoji"
        @click="panel = panel === 'emoji' ? null : 'emoji'"
      >
        <Smile :size="21" />
      </button>
      <button
        v-if="text.trim() || !canAttach"
        type="submit"
        class="icon-btn send"
        :aria-label="t('chat.send')"
        data-testid="send"
      >
        <Send :size="19" />
      </button>
      <button v-else type="button" class="icon-btn" :aria-label="t('chat.voice')" @click="record">
        <Mic :size="21" />
      </button>
    </form>
  </div>
</template>

<style scoped>
.composer {
  position: relative;
  padding: 8px max(8px, env(safe-area-inset-right)) calc(8px + env(safe-area-inset-bottom))
    max(8px, env(safe-area-inset-left));
  background: var(--surface);
  border-top: 1px solid var(--line);
}
.bar {
  display: flex;
  align-items: flex-end;
  gap: 4px;
}
.bar > .grow {
  align-self: center;
  color: var(--danger);
}
textarea {
  flex: 1;
  min-width: 0;
  min-height: 44px;
  padding: 10px 14px;
  resize: none;
  border: 1px solid transparent;
  border-radius: 22px;
  outline: 0;
  background: var(--surface-2);
  /* iOS zooms into fields with smaller text. */
  font-size: max(16px, var(--font-size));
}
textarea:focus {
  border-color: var(--accent);
}
.send {
  border-radius: 50%;
  background: var(--accent);
  color: var(--on-accent);
}
.send:hover:not(:disabled) {
  background: var(--accent);
  filter: brightness(1.1);
}
.context {
  padding: 0 8px 6px;
}
.block {
  display: block;
}
.menu {
  bottom: calc(100% + 6px);
  inset-inline-start: 8px;
}
.menu.wide {
  inset-inline: auto 8px;
}
@media (max-width: 767px) {
  .menu.wide {
    inset-inline: 8px;
  }
}
.suggestions {
  margin: 0;
  list-style: none;
}
[aria-selected='true'] button {
  background: var(--hover);
}
</style>
