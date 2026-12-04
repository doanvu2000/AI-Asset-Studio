import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
const app = 'L:/AI/AI-Asset-Studio/app'
export default defineConfig({
  root: app + '/src/renderer',
  cacheDir: 'L:/AI/AI-Asset-Studio/scratch/wp20c/cache',
  resolve: { alias: { '@': app + '/src/renderer/src' } },
  plugins: [vue()],
  define: { __APP_VERSION__: '"0"' },
  server: { port: 5321, strictPort: true, host: '127.0.0.1', fs: { strict: false } }
})
