import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { handleNav } from './api/nav'
import { handleStocks } from './api/stocks'

/** Serves /api/nav during `npm run dev` the same way Vercel does in production. */
const devApi = (): Plugin => ({
  name: 'stillwell-dev-api',
  configureServer(server) {
    for (const [path, handle] of [['/api/nav', handleNav], ['/api/stocks', handleStocks]] as const) {
      server.middlewares.use(path, async (req, res) => {
        const r = req as unknown as { originalUrl?: string; url?: string; method?: string }
        const response = await handle(new Request(`http://localhost${r.originalUrl ?? r.url}`, { method: r.method }))
        res.statusCode = response.status
        response.headers.forEach((value, key) => res.setHeader(key, value))
        res.end(new Uint8Array(await response.arrayBuffer()))
      })
    }
  }
})

export default defineConfig({ plugins: [react(), tailwindcss(), devApi(), VitePWA({ registerType: 'autoUpdate', includeAssets: ['favicon.svg'], workbox: { navigateFallbackDenylist: [/^\/api\//] }, manifest: { name: 'Stillwell — Personal Finance', short_name: 'Stillwell', description: 'A quiet, private space to see your money clearly.', theme_color: '#f5f7f3', background_color: '#f5f7f3', display: 'standalone', start_url: '/', icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }] } })] })
