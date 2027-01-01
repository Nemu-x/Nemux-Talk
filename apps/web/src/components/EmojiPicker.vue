<script lang="ts">
import { ref } from 'vue'

/** Only in memory, like everything that says something about the conversations. */
const recent = ref<string[]>([])
const GROUPS: Record<string, string[]> = Object.fromEntries(
  Object.entries({
    smileys:
      '😀 😃 😄 😁 😆 😅 🤣 😂 🙂 🙃 😉 😊 😇 🥰 😍 🤩 😘 😗 😚 😋 😛 😜 🤪 😝 🤗 🤭 🤫 🤔 🤐 🤨 😐 😑 😶 😏 😒 🙄 😬 😌 😔 😪 😴 😷 🤒 🤕 🤢 🤧 🥵 🥶 🤯 🤠 🥳 😎 🤓 🧐 😕 😟 🙁 😮 😯 😲 😳 🥺 😦 😨 😰 😥 😢 😭 😱 😖 😞 😓 😩 😫 🥱 😤 😡 😠 🤬 😈 💀 💩 🤡 👻 👽 🤖 😺 🙈',
    gestures:
      '👍 👎 👌 🤌 🤏 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ 👋 🤚 ✋ 🖖 👏 🙌 👐 🤲 🤝 🙏 ✍️ 💪 🧠 👀 👂 👶 🧑 👩 👨 🧓 🙋 🙆 🙅 🤷 🤦 🙇 🏃 💃 🕺 🧑‍💻 🧑‍🍳 🧑‍🎓 👥 👨‍👩‍👧',
    hearts:
      '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 💔 ❣️ 💕 💞 💓 💗 💖 💘 💝 💋 💯 💢 💥 💫 💦 🔥 ✨ 🌟 ⭐ 🎉 🎊 🎈 🎁 🏆 🥇',
    nature:
      '🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🐔 🐧 🐦 🦆 🦉 🐝 🦋 🐞 🐢 🐙 🐠 🐬 🐳 🌵 🌲 🌴 🌱 🍀 🌷 🌹 🌻 🌞 🌙 ☀️ ⛅ 🌧️ ⛈️ ❄️ ⛄ 🌈 🌊',
    food: '🍏 🍎 🍊 🍋 🍌 🍉 🍇 🍓 🫐 🍒 🍍 🥑 🍅 🥕 🌽 🍞 🥐 🧀 🥚 🍳 🥞 🍔 🍟 🍕 🌮 🥗 🍝 🍜 🍣 🍪 🎂 🍰 🍫 🍿 🍦 ☕ 🍵 🧃 🥤 🍺 🍻 🥂 🍷',
    objects:
      '✅ ❌ ❗ ❓ ⚠️ ⛔ 🚫 ➕ ➖ ➡️ ⬅️ ⬆️ ⬇️ 🔄 🆗 🆕 🔔 🔕 🔊 🔇 📣 💬 💡 🔎 🔒 🔓 🔑 🔧 🛠️ ⚙️ 💻 🖥️ 📱 🖨️ 📷 🎥 🎤 🎧 📞 ✉️ 📦 📎 📌 📍 📝 📄 📁 📊 📈 📉 📅 ⏰ ⏳ 💰 💳 🚀 ✈️ 🚗 🚌 🚲 🏠 🏢 🏖️ ⚽ 🏀 🎮 🎵',
  }).map(([name, list]) => [name, list.split(' ')]),
)
const ICONS: Record<string, string> = {
  smileys: '😀',
  gestures: '👍',
  hearts: '❤️',
  nature: '🌱',
  food: '☕',
  objects: '💡',
}
</script>

<script setup lang="ts">
import { t } from '../i18n'

/** Reactions need few and fast ones, so the common ones come first there. */
defineProps<{ quick?: boolean }>()
const emit = defineEmits<{ pick: [emoji: string] }>()
const QUICK = '👍 ❤️ 😂 😮 😢 🙏 🎉 🔥'.split(' ')
const group = ref('smileys')
function pick(emoji: string) {
  recent.value = [emoji, ...recent.value.filter((item) => item !== emoji)].slice(0, 16)
  emit('pick', emoji)
}
</script>

<template>
  <div class="picker" data-testid="emoji-picker">
    <div v-if="quick || recent.length" class="grid first">
      <button
        v-for="emoji in quick ? QUICK : recent.slice(0, 8)"
        :key="emoji"
        type="button"
        @click="pick(emoji)"
      >
        {{ emoji }}
      </button>
    </div>
    <div class="grid all">
      <button v-for="emoji in GROUPS[group]" :key="emoji" type="button" @click="pick(emoji)">
        {{ emoji }}
      </button>
    </div>
    <div class="tabs">
      <button
        v-for="(icon, name) in ICONS"
        :key="name"
        type="button"
        :aria-label="t(`emoji.${name}`)"
        :aria-pressed="group === name"
        @click="group = String(name)"
      >
        {{ icon }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.picker {
  display: grid;
  width: min(360px, calc(100vw - 32px));
}
.grid {
  display: grid;
  grid-template-columns: repeat(8, minmax(0, 1fr));
}
.first {
  border-bottom: 1px solid var(--line);
}
.all {
  align-content: start;
  height: 220px;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.picker button {
  display: grid;
  place-items: center;
  width: 100%;
  min-height: 44px;
  padding: 0;
  font-size: 23px;
  line-height: 1;
}
.picker button:hover {
  background: var(--hover);
}
.tabs {
  display: flex;
  border-top: 1px solid var(--line);
}
.tabs button {
  font-size: 19px;
  border-bottom: 3px solid transparent;
  border-radius: 0;
}
.tabs [aria-pressed='true'] {
  border-color: var(--accent);
}
@media (max-width: 767px) {
  .picker {
    width: 100%;
  }
}
</style>
