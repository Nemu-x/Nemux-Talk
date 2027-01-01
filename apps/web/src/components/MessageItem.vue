<script setup lang="ts">
import {
  Check,
  CheckCheck,
  Download,
  File as FileIcon,
  MessagesSquare,
  MoreVertical,
  SmilePlus,
} from '@lucide/vue'
import type { ChatMessage, RichObject } from '@nemux/shared'
import { computed, ref } from 'vue'
import { formatTime, t } from '../i18n'
import { previewText } from '../lib/markdown'
import { services } from '../lib/services'
import { attachments, filePreview, fileUrl } from '../lib/urls'
import { useSettings } from '../stores/settings'
import AvatarImage from './AvatarImage.vue'
import RichText from './RichText'

const props = defineProps<{
  message: ChatMessage
  /** Follows a message of the same author within a few minutes. */
  grouped: boolean
  showAuthor: boolean
  read: boolean
  canReact: boolean
  highlighted: boolean
  inThread: boolean
}>()
const emit = defineEmits<{
  menu: [message: ChatMessage, anchor: HTMLElement]
  react: [message: ChatMessage, emoji: string]
  picker: [message: ChatMessage, anchor: HTMLElement]
  jump: [id: number]
  thread: [id: number]
  media: [file: RichObject]
}>()

const settings = useSettings()
const own = computed(
  () => props.message.actorType === 'users' && props.message.actorId === services().user.id,
)
const files = computed(() => attachments(props.message))
const parent = computed(() => props.message.parent)
/** A bare "{file}" is only the placeholder of the attachment shown below it. */
const text = computed(() => (/^(\{file\d*\}\s*)+$/.test(props.message.message) ? '' : props.message.message))
const brokenPreviews = ref(new Set<string>())
const kind = (file: RichObject) => (file.mimetype ?? '').split('/')[0]
const canPreview = (file: RichObject) =>
  file['preview-available'] === 'yes' && !brokenPreviews.value.has(file.id)
function size(file: RichObject): string {
  const bytes = Number(file.size)
  if (!bytes) return ''
  const unit = Math.min(3, Math.floor(Math.log(bytes) / Math.log(1024)))
  return `${(bytes / 1024 ** unit).toFixed(unit ? 1 : 0)} ${['B', 'KB', 'MB', 'GB'][unit]}`
}
const markBroken = (id: string) => (brokenPreviews.value = new Set(brokenPreviews.value).add(id))
</script>

<template>
  <div v-if="message.systemMessage" class="system" data-testid="system-message">
    <RichText :text="message.message" :objects="message.messageParameters" />
    <time class="small">{{ formatTime(message.timestamp) }}</time>
  </div>
  <article v-else class="message" :class="{ own, grouped, highlighted }" data-testid="message">
    <AvatarImage
      v-if="showAuthor && !own"
      class="author"
      :user-id="message.actorType === 'users' ? message.actorId : null"
      :name="message.actorDisplayName"
      :size="settings.avatar(34)"
    />
    <div class="bubble">
      <strong v-if="showAuthor && !own && !grouped" class="name small">
        {{ message.actorDisplayName || t('common.unknown') }}
      </strong>
      <button v-if="parent" class="quote small" @click="emit('jump', parent.id)">
        <template v-if="'message' in parent && !parent.deleted">
          <strong>{{ parent.actorDisplayName }}</strong>
          <span class="ellipsis">{{ previewText(parent) }}</span>
        </template>
        <em v-else>{{ t('chat.deleted') }}</em>
      </button>
      <em v-if="message.deleted" class="muted">{{ t('chat.deleted') }}</em>
      <template v-else>
        <div v-for="file in files" :key="file.id" class="file">
          <audio
            v-if="kind(file) === 'audio' && fileUrl(file)"
            controls
            preload="none"
            :src="fileUrl(file)!"
          />
          <button
            v-else-if="(kind(file) === 'image' || kind(file) === 'video') && canPreview(file)"
            class="preview"
            :aria-label="file.name"
            @click="emit('media', file)"
          >
            <img
              :src="filePreview(file)"
              :alt="file.name"
              loading="lazy"
              decoding="async"
              @error="markBroken(file.id)"
            />
          </button>
          <div class="row">
            <FileIcon :size="20" aria-hidden="true" />
            <span class="grow">
              <span class="ellipsis block">{{ file.name }}</span>
              <span class="small muted">{{ size(file) }}</span>
            </span>
            <a
              v-if="fileUrl(file)"
              class="icon-btn"
              :href="fileUrl(file)!"
              :download="file.name"
              :aria-label="file.name"
            >
              <Download :size="18" />
            </a>
          </div>
        </div>
        <RichText
          v-if="text"
          :text="text"
          :objects="message.messageParameters"
          :markdown="message.markdown"
        />
      </template>
      <footer class="small muted">
        <span v-if="message.lastEditTimestamp">{{ t('chat.edited') }}</span>
        <span v-if="message.silent">{{ t('chat.silent') }}</span>
        <time>{{ formatTime(message.timestamp) }}</time>
        <span v-if="own" role="img" :aria-label="t(read ? 'chat.read' : 'chat.sent')">
          <CheckCheck v-if="read" :size="15" class="read" /><Check v-else :size="15" />
        </span>
      </footer>
      <button
        v-if="message.isThread && !inThread && message.threadId"
        class="thread small"
        @click="emit('thread', message.threadId)"
      >
        <MessagesSquare :size="15" /> {{ t('chat.replies', { count: message.threadReplies ?? 0 }) }}
      </button>
      <div v-if="Object.keys(message.reactions).length" class="reactions">
        <button
          v-for="(count, emoji) in message.reactions"
          :key="emoji"
          :disabled="!canReact"
          :aria-pressed="message.reactionsSelf?.includes(String(emoji)) ?? false"
          @click="emit('react', message, String(emoji))"
        >
          {{ emoji }} {{ count }}
        </button>
      </div>
    </div>
    <div v-if="!message.deleted" class="tools">
      <button
        v-if="canReact"
        class="icon-btn"
        :aria-label="t('action.react')"
        @click="emit('picker', message, $event.currentTarget as HTMLElement)"
      >
        <SmilePlus :size="18" />
      </button>
      <button
        class="icon-btn"
        :aria-label="t('common.more')"
        data-testid="message-menu"
        @click="emit('menu', message, $event.currentTarget as HTMLElement)"
      >
        <MoreVertical :size="18" />
      </button>
    </div>
  </article>
</template>

<style scoped>
.message {
  display: flex;
  align-items: flex-end;
  gap: 8px;
  margin-top: var(--gap);
}
.message.grouped {
  margin-top: 3px;
}
.message.grouped .author {
  visibility: hidden;
}
.own {
  flex-direction: row-reverse;
}
.bubble {
  max-width: min(75%, 620px);
  min-width: 0;
  padding: 8px 12px;
  border-radius: var(--bubble-radius);
  border-end-start-radius: var(--bubble-corner);
  background: var(--bubble);
  overflow-wrap: anywhere;
}
.own .bubble {
  --muted: var(--own-muted);
  --link: var(--own-link);
  color: var(--own-text);
  background: var(--own);
  border-end-start-radius: var(--bubble-radius);
  border-end-end-radius: var(--bubble-corner);
}
.highlighted .bubble {
  outline: 2px solid var(--accent);
}
.name {
  color: var(--link);
}
.quote {
  display: grid;
  width: 100%;
  margin: 4px 0;
  padding: 4px 10px;
  text-align: start;
  border-inline-start: 3px solid var(--accent);
  border-radius: 6px;
  background: var(--hover);
}
footer {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 6px;
}
.read {
  color: var(--link);
}
.system {
  display: flex;
  justify-content: center;
  gap: 8px;
  margin: 10px auto;
  color: var(--muted);
  font-size: 0.88em;
  text-align: center;
}
.tools {
  display: flex;
  opacity: 0;
  color: var(--muted);
}
.message:hover .tools,
.tools:focus-within {
  opacity: 1;
}
@media (hover: none) {
  .tools {
    opacity: 0.7;
  }
  .tools .icon-btn:first-child:not(:last-child) {
    display: none;
  }
}
.reactions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 4px;
}
.reactions button {
  min-height: 30px;
  padding: 0 9px;
  border: 1px solid var(--line);
  border-radius: 15px;
  background: var(--surface-2);
  color: var(--text);
}
.reactions button[aria-pressed='true'] {
  border-color: var(--accent);
  box-shadow: inset 0 0 0 1px var(--accent);
}
.thread {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 34px;
  color: var(--link);
}
.file {
  margin: 4px 0;
}
.file .row {
  min-width: 200px;
}
.preview {
  display: block;
  padding: 0;
}
.preview img {
  display: block;
  max-width: 100%;
  max-height: 320px;
  border-radius: 10px;
}
audio {
  max-width: 100%;
}
.block {
  display: block;
}
.bubble :deep(.rich > p + p) {
  margin-top: 8px;
}
.bubble :deep(pre) {
  margin: 6px 0;
  padding: 10px;
  overflow-x: auto;
  border-radius: 8px;
  background: var(--hover);
}
.bubble :deep(blockquote) {
  margin: 6px 0;
  padding-inline-start: 10px;
  border-inline-start: 3px solid var(--line);
}
.bubble :deep(ul),
.bubble :deep(ol) {
  margin: 4px 0;
  padding-inline-start: 22px;
}
.bubble :deep(h1),
.bubble :deep(h2),
.bubble :deep(h3) {
  font-size: 1.1em;
}
.bubble :deep(.mention) {
  color: var(--link);
  font-weight: 600;
}
.bubble :deep(.mention.own) {
  padding: 0 5px;
  border-radius: 6px;
  background: var(--accent);
  color: var(--on-accent);
}
</style>
