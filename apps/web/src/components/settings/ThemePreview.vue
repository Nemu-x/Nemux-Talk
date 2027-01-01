<script setup lang="ts">
/** The whole app in small, drawn with the colours of one theme. It is a picture, so it has no text to read. */
defineProps<{ look: Record<string, string> }>()
</script>

<template>
  <span class="preview" :style="look" aria-hidden="true">
    <span class="nav"><i class="on" /><i /><i /></span>
    <span class="side">
      <span v-for="index in 4" :key="index" class="room" :class="{ current: index === 2 }">
        <i class="face" :class="{ second: index === 3 }" />
        <span><b /><small /></span>
        <em v-if="index === 1" />
      </span>
    </span>
    <span class="chat">
      <span class="bar"><b /><i /></span>
      <span class="messages">
        <span class="bubble"><b /><small /></span>
        <span class="bubble own"><b /></span>
        <span class="bubble short"><small /></span>
      </span>
      <span class="field"><i /></span>
    </span>
  </span>
</template>

<style scoped>
.preview {
  display: flex;
  height: 112px;
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--bg);
}
.preview span,
.preview i,
.preview b,
.preview small,
.preview em {
  display: block;
  flex: none;
}
b,
small {
  height: 4px;
  border-radius: 2px;
  background: var(--text);
}
small {
  background: var(--muted);
}
.nav {
  display: grid !important;
  align-content: start;
  justify-items: center;
  gap: 8px;
  width: 9%;
  padding-top: 9px;
  background: var(--nav);
}
.nav i {
  width: 7px;
  height: 7px;
  border-radius: 3px;
  background: var(--nav-text);
  opacity: 0.6;
}
.nav .on {
  background: var(--nav-current);
  opacity: 1;
}
.side {
  display: grid !important;
  align-content: start;
  gap: 2px;
  width: 35%;
  padding: 6px 4px;
  background: var(--sidebar);
  border-inline-end: 1px solid var(--line);
}
.room {
  display: flex !important;
  align-items: center;
  gap: 5px;
  height: 22px;
  padding: 0 4px;
  border-radius: 5px;
}
.room.current {
  background: var(--selected);
}
.room > span {
  display: grid !important;
  flex: 1 !important;
  gap: 4px;
  min-width: 0;
}
.room b {
  width: 70%;
}
.room small {
  width: 90%;
}
.face {
  width: 13px;
  height: 13px;
  border-radius: 50%;
  background: var(--accent);
}
.face.second {
  background: var(--accent-2);
}
.room em {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--accent);
}
.chat {
  display: flex !important;
  flex: 1 !important;
  flex-direction: column;
  min-width: 0;
}
.bar {
  display: flex !important;
  align-items: center;
  justify-content: space-between;
  height: 18px;
  padding: 0 8px;
  background: var(--surface);
  border-bottom: 1px solid var(--line);
}
.bar b {
  width: 40%;
}
.bar i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--link);
}
.messages {
  display: grid !important;
  flex: 1 !important;
  align-content: center;
  gap: 5px;
  padding: 0 8px;
}
.bubble {
  display: grid !important;
  gap: 4px;
  width: 62%;
  padding: 5px 7px;
  border-radius: 7px;
  background: var(--bubble);
}
.bubble small {
  width: 65%;
}
.bubble.own {
  justify-self: end;
  width: 54%;
  background: var(--own);
}
.bubble.own b {
  background: var(--own-text);
}
.bubble.short {
  width: 40%;
}
.field {
  display: flex !important;
  justify-content: flex-end;
  align-items: center;
  height: 15px;
  margin: 0 8px 6px;
  padding: 0 2px;
  border-radius: 8px;
  background: var(--surface-2);
}
.field i {
  width: 11px;
  height: 11px;
  border-radius: 50%;
  background: var(--accent);
}
</style>
