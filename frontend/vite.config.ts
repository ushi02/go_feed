import { defineConfig } from 'vite'

export default defineConfig({
  server: {
    proxy: {
      '/api/subscriptions/preview': {
        target: process.env.PREVIEW_API_PROXY_TARGET || process.env.API_PROXY_TARGET || 'http://localhost:8080',
        changeOrigin: false,
      },
      '/api/chat': {
        target: process.env.CHAT_API_PROXY_TARGET || process.env.API_PROXY_TARGET || 'http://localhost:8080',
        changeOrigin: false,
      },
      '/api': {
        target: process.env.API_PROXY_TARGET || 'http://localhost:8080',
        changeOrigin: false,
      },
    },
  },
})
