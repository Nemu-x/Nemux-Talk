<script setup lang="ts">
const emit = defineEmits<{ pick: [emoji: string] }>()
const emojis =
  '👍 ❤️ 😂 😮 😢 🙏 🎉 🔥 😀 😃 😄 😁 😅 🤣 😊 😇 🙂 😉 😍 😘 😋 😎 🤔 🤨 😐 😏 🙄 😬 😴 😷 🤒 🤯 🥳 😕 😟 😳 🥺 😭 😱 😡 💀 💩 🤖 👋 👌 🤞 👏 🙌 🤝 💪 👀 🧠 💡 ✅ ❌ ❗ ❓ 💯 ⭐ ⚡ ☕ 🍕 🍺 🎂 🚀 📌 📎 📅 🔒 🔧'.split(
    ' ',
  )
</script>

<template>
  <div class="picker" role="listbox">
    <button
      v-for="emoji in emojis"
      :key="emoji"
      role="option"
      :aria-label="emoji"
      @click="emit('pick', emoji)"
    >
      {{ emoji }}
    </button>
  </div>
</template>

<style scoped>
.picker {
  display: grid;
  grid-template-columns: repeat(8, 1fr);
  max-height: 220px;
  overflow-y: auto;
}
.picker button {
  justify-content: center;
  min-width: 36px;
  min-height: 38px;
  padding: 0;
  font-size: 21px;
}
</style>
