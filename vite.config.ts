import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath, URL } from 'node:url'

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url))

export default defineConfig({
  // Göreli yol: aynı derleme hem localhost'ta hem GitHub Pages alt yolunda çalışır.
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': r('./src'),
      // Next.js API'lerinin küçük yerel karşılıkları
      'next/dynamic': r('./src/shims/next-dynamic.tsx'),
      'next/navigation': r('./src/shims/next-navigation.ts'),
    },
  },
  build: { chunkSizeWarningLimit: 2000 },
  server: { port: 5173, open: true },
})
