/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173, host: true },
  build: {
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        // split the big libraries into their own chunks (loaded only by the pages that need them)
        manualChunks(id: string) {
          if (!id.includes('node_modules')) return undefined
          if (/[\/](three|@react-three|three-stdlib|camera-controls)[\/]/.test(id)) return 'three'
          if (/[\/](recharts|d3-[a-z]+|victory-vendor)[\/]/.test(id)) return 'charts'
          if (/[\/](leaflet|react-leaflet|@react-leaflet)[\/]/.test(id)) return 'map'
          return undefined
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/__tests__/setup.ts'],
  },
})
