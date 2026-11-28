import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { fileURLToPath, URL } from 'node:url'

export default defineConfig({
  base: '/',
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: [
        'icon.svg',
        'icons/icon-192.png',
        'icons/icon-512.png',
        'foods/cn-foods.v1.json'
      ],
      manifest: {
        name: '清零球 ZeroSphere',
        short_name: '清零球',
        description: '把每天的饮食和运动变成一颗可以触摸的玻璃球。',
        theme_color: '#10231f',
        background_color: '#071512',
        display: 'standalone',
        start_url: '/',
        icons: [
          {
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: '/icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any'
          }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,json,wasm,task,glb}'],
        maximumFileSizeToCacheInBytes: 24 * 1024 * 1024,
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/functions\//, /^\/api\//, /^\/__qoder_auth\//, /^\/__local\//]
      }
    })
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    }
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    watch: {
      ignored: ['**/资产/**']
    },
    proxy: {
      '/functions/v1/app': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true
      },
      '/__qoder_auth': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true
      },
      '/__local/': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true
      }
    }
  },
  preview: {
    port: 4174,
    proxy: {
      '/functions/v1/app': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true
      },
      '/__qoder_auth': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true
      },
      '/__local/': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true
      }
    }
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./tests/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'tests/functions/**/*.test.ts'],
    coverage: {
      reporter: ['text']
    }
  }
})