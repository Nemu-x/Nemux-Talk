<script setup lang="ts">
import { ChartColumn, File as FileIcon, Link as LinkIcon, Mic, Music, Pin, Play } from '@lucide/vue'
import type { ChatMessage, RichObject, Room } from '@nemux/shared'
import { type Component, computed, ref, shallowRef, watch } from 'vue'
import { formatListTime, t } from '../i18n'
import { errorText } from '../lib/errors'
import { fileSize, kindOfFile, linksIn } from '../lib/files'
import { previewText, safeUrl } from '../lib/markdown'
import { services } from '../lib/services'
import { attachments, filePreview } from '../lib/urls'
import { useChat } from '../stores/chat'

/** What was shared here. The same lists as in the official Talk, except for the links. */
type Kind = 'media' | 'file' | 'audio' | 'voice' | 'link' | 'poll' | 'pinned'
const props = defineProps<{ room: Room }>()
const emit = defineEmits<{ jump: [id: number]; media: [file: RichObject, all: RichObject[]] }>()
const { api, capabilities } = services()
const chat = useChat()
const KINDS: Kind[] = ['media', 'file', 'audio', 'voice', 'link', 'poll', 'pinned']
const icons: Partial<Record<Kind, Component>> = {
  file: FileIcon,
  audio: Music,
  voice: Mic,
  poll: ChartColumn,
  pinned: Pin,
}
const kind = ref<Kind>('media')
const items = shallowRef<ChatMessage[]>([])
const last = ref(0)
const busy = ref(false)
const problem = shallowRef<unknown>(null)
const available = capabilities.has('rich-object-list-media')

async function load(more = false) {
  const { token } = props.room
  const wanted = kind.value
  const current = () => token === props.room.token && wanted === kind.value
  if (!more) {
    items.value = []
    last.value = 0
  }
  if (!available || wanted === 'link') return
  busy.value = true
  try {
    const page = await api.shared(token, wanted, last.value)
    if (!current()) return
    const known = new Set(items.value.map((item) => item.id))
    const fresh = page.messages.filter((item) => !known.has(item.id))
    items.value = [...items.value, ...fresh]
    last.value = fresh.length ? page.lastGiven : 0
    problem.value = null
  } catch (error) {
    if (current()) problem.value = error
  } finally {
    if (current()) busy.value = false
  }
}
watch([() => props.room.token, kind], () => void load(), { immediate: true })

const pictures = computed(() =>
  items.value.flatMap((message) => attachments(message).map((file) => ({ message, file }))),
)
/** The server keeps no list of links, so these come from the messages that are loaded here. */
const links = computed(() =>
  kind.value !== 'link'
    ? []
    : [...chat.messages].reverse().flatMap((message) =>
        linksIn(message.systemMessage ? '' : message.message).flatMap((text) => {
          const href = safeUrl(text)
          return href ? [{ href, message }] : []
        }),
      ),
)
const empty = computed(() => (kind.value === 'link' ? !links.value.length : !items.value.length))
</script>

<template>
  <div class="media">
    <div class="chips" role="group" :aria-label="t('media.kinds')">
      <button
        v-for="name in KINDS"
        :key="name"
        class="chip"
        :aria-pressed="kind === name"
        :data-testid="`media-${name}`"
        @click="kind = name"
      >
        {{ t(`media.${name}`) }}
      </button>
    </div>
    <p v-if="kind === 'link'" class="small muted">{{ t('media.linkHint') }}</p>
    <div v-if="kind === 'media'" class="pictures">
      <button
        v-for="{ message, file } in pictures"
        :key="`${message.id}-${file.id}`"
        :aria-label="file.name"
        @click="
          emit(
            'media',
            file,
            pictures.map((item) => item.file),
          )
        "
      >
        <img :src="filePreview(file, 256)" :alt="file.name" loading="lazy" decoding="async" />
        <Play v-if="kindOfFile(file) === 'video'" :size="26" aria-hidden="true" />
      </button>
    </div>
    <ul v-else-if="kind === 'link'" class="list">
      <li v-for="(item, index) in links" :key="index" class="item">
        <LinkIcon :size="19" aria-hidden="true" />
        <span class="grow">
          <a class="ellipsis block" :href="item.href" target="_blank" rel="noopener noreferrer nofollow">{{
            item.href
          }}</a>
          <button class="small muted ellipsis block origin" @click="emit('jump', item.message.id)">
            {{ item.message.actorDisplayName }}, {{ formatListTime(item.message.timestamp) }}
          </button>
        </span>
      </li>
    </ul>
    <ul v-else class="list">
      <li v-for="message in items" :key="message.id">
        <button class="item" data-testid="shared-item" @click="emit('jump', message.id)">
          <component :is="icons[kind]" :size="20" aria-hidden="true" />
          <span class="grow">
            <span class="ellipsis block">{{ attachments(message)[0]?.name ?? previewText(message) }}</span>
            <span class="small muted ellipsis block">{{
              [
                attachments(message)[0] ? fileSize(attachments(message)[0]!) : '',
                message.actorDisplayName,
                formatListTime(message.timestamp),
              ]
                .filter(Boolean)
                .join(', ')
            }}</span>
          </span>
        </button>
      </li>
    </ul>
    <p v-if="problem" role="alert">
      {{ errorText(problem) }} <button class="btn" @click="load()">{{ t('common.retry') }}</button>
    </p>
    <p v-else-if="busy" class="muted" role="status">{{ t('common.loading') }}</p>
    <p v-else-if="empty" class="muted">{{ t('media.empty') }}</p>
    <button v-else-if="last" class="btn" @click="load(true)">{{ t('search.more') }}</button>
  </div>
</template>

<style scoped>
.media {
  display: grid;
  gap: 12px;
}
.pictures {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(92px, 1fr));
  gap: 6px;
}
.pictures button {
  position: relative;
  display: grid;
  place-items: center;
  padding: 0;
  overflow: hidden;
  aspect-ratio: 1;
  background: var(--surface-2);
}
.pictures img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.pictures svg {
  position: absolute;
  color: #fff;
  filter: drop-shadow(0 1px 4px rgb(0 0 0 / 70%));
}
.origin {
  max-width: 100%;
  padding: 0;
}
</style>
