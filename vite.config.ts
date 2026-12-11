import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const processEnv = (globalThis as typeof globalThis & { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}

export default defineConfig({
  plugins: [react(), {
    name: 'assessment-entry',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url?.split('?')[0].match(/^\/assessment\/?$/)) req.url = '/assessment/index.html'
        next()
      })
    },
  }],
  server: {
    host: '127.0.0.1',
    port: Number(processEnv.LOCAL_AGENT_WEB_PORT || 5173),
    strictPort: true,
    proxy: {
      '/api': { target: `http://127.0.0.1:${Number(processEnv.PORT || 8787)}`, changeOrigin: false },
    },
  },
})
