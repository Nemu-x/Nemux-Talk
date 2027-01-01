import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { aliases } from '../../aliases'
import { define } from './build-info'

/** The worker is one classic script, since module workers lack support in Firefox. */
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  publicDir: false,
  resolve: { alias: aliases },
  define,
  build: {
    outDir: '../../dist/web',
    emptyOutDir: false,
    target: 'es2022',
    lib: { entry: 'src/sw.ts', formats: ['iife'], name: 'nemuxTalkWorker', fileName: () => 'worker.js' },
  },
})
