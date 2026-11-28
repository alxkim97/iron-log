import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { readFileSync } from 'fs'
import { fileURLToPath } from 'url'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url)))

export default defineConfig(({ mode }) => ({
  // Relative paths so Electron can load dist/index.html straight off disk.
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  // npm run demo: fake in-memory data instead of Supabase (src/demoData.js)
  resolve: mode === 'demo' ? { alias: [{ find: /^(\.\.?\/)+data\.js$/, replacement: fileURLToPath(new URL('./src/demoData.js', import.meta.url)) }] } : {},
  server: {
    host: true, // reachable from the phone on the same Wi-Fi during dev
    watch: { ignored: ['**/release/**', '**/dist/**', '**/legacy/**', '**/raw data/**'] },
  },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Iron Log',
        short_name: 'Iron Log',
        description: 'Workout logger',
        theme_color: '#141117',
        background_color: '#141117',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,woff2}'],
        importScripts: ['push-sw.js'], // rest-over Web Push (public/push-sw.js)
      },
    }),
  ],
}))
