import { defineStore } from 'pinia'
import { ref } from 'vue'

export interface Toast {
  id: number
  text: string
  kind: 'info' | 'error'
}

export const useUi = defineStore('ui', () => {
  const toasts = ref<Toast[]>([])
  const sessionExpired = ref(false)
  const updateReady = ref(false)
  /** Text handed over by the share target, waiting for a conversation to be chosen. */
  const sharedText = ref('')
  let nextId = 1

  function toast(text: string, kind: Toast['kind'] = 'info'): void {
    const id = nextId++
    toasts.value = [...toasts.value.slice(-2), { id, text, kind }]
    setTimeout(() => dismiss(id), kind === 'error' ? 7000 : 4000)
  }
  function dismiss(id: number): void {
    toasts.value = toasts.value.filter((item) => item.id !== id)
  }
  return { toasts, sessionExpired, updateReady, sharedText, toast, dismiss }
})
