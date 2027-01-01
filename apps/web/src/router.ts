import { createRouter, createWebHistory } from 'vue-router'
import { detectBase } from './lib/services'

/** All pages live below /app/, which is the single deep link route of the server side. */
export const router = createRouter({
  history: createWebHistory(detectBase(location.pathname)),
  routes: [
    {
      path: '/app/chats',
      name: 'chats',
      component: () => import('./views/ChatsView.vue'),
      children: [
        {
          path: '/app/chat/:token([a-z0-9]{4,30})',
          name: 'chat',
          component: () => import('./views/ChatView.vue'),
        },
      ],
    },
    { path: '/app/calls', name: 'calls', component: () => import('./views/CallsView.vue') },
    { path: '/app/contacts', name: 'contacts', component: () => import('./views/ContactsView.vue') },
    { path: '/app/settings', name: 'settings', component: () => import('./views/SettingsView.vue') },
    { path: '/app/share', name: 'share', component: () => import('./views/ShareView.vue') },
    { path: '/:any(.*)*', redirect: '/app/chats' },
  ],
})
