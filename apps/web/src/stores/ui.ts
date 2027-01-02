import { defineStore } from 'pinia'
import { ref, shallowRef } from 'vue'

export interface Toast {
  id: number
  text: string
  kind: 'info' | 'error'
  /** Something to do about it. Such a message stays until somebody has decided. */
  action?: { label: string; run: () => unknown }
}

export interface Question {
  title: string
  text?: string
  /** What the button says. It names what happens, never just "OK". */
  confirm: string
  danger?: boolean
}

export const useUi = defineStore('ui', () => {
  const toasts = ref<Toast[]>([])
  const sessionExpired = ref(false)
  const updateReady = ref(false)
  /** Text handed over by the share target, waiting for a conversation to be chosen. */
  const sharedText = ref('')
  let nextId = 1

  function toast(text: string, kind: Toast['kind'] = 'info', action?: Toast['action']): void {
    const id = nextId++
    toasts.value = [...toasts.value.slice(-2), { id, text, kind, action }]
    if (action) return
    setTimeout(() => dismiss(id), kind === 'error' ? 7000 : 4000)
  }
  function dismiss(id: number): void {
    toasts.value = toasts.value.filter((item) => item.id !== id)
  }
  /** Before everything that cannot be taken back. */
  const question = shallowRef<Question | null>(null)
  let settle: (answer: boolean) => void = () => undefined
  function ask(next: Question): Promise<boolean> {
    settle(false)
    question.value = next
    return new Promise((resolve) => (settle = resolve))
  }
  function answer(yes: boolean): void {
    question.value = null
    settle(yes)
  }
  return { question, ask, answer, toasts, sessionExpired, updateReady, sharedText, toast, dismiss }
})
