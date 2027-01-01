import { fileURLToPath } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'
import { aliases } from '../../aliases'
import { define } from './build-info'

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  // Relative, because the install path (web root, custom_apps, sub path) is unknown at build time.
  base: './',
  plugins: [vue()],
  resolve: { alias: aliases },
  define,
  build: {
    outDir: '../../dist/web',
    emptyOutDir: true,
    target: 'es2022',
    manifest: 'vite-manifest.json',
    modulePreload: false,
    sourcemap: false,
  },
})
