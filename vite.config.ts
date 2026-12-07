import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { crx } from '@crxjs/vite-plugin'
import manifest from './manifest.config.ts'

export default defineConfig({
  plugins: [vue(), crx({ manifest })],
  server: {
    // 允许扩展页面（chrome-extension://）访问 dev server，HMR 必需
    cors: {
      origin: [/chrome-extension:\/\//],
    },
  },
})
