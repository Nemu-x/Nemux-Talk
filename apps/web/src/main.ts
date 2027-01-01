import { createPinia } from 'pinia'
import { createApp } from 'vue'
import App from './App.vue'
import { followKeyboard } from './lib/viewport'
import { router } from './router'
import './styles.css'

followKeyboard()
createApp(App).use(createPinia()).use(router).mount('#nemux-talk')
