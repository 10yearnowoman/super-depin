import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const processEnv = (globalThis as typeof globalThis & { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: Number(processEnv.LOCAL_AGENT_WEB_PORT || 5173),
    strictPort: true,
    proxy: {
      '/api': `http://127.0.0.1:${Number(processEnv.PORT || 8787)}`,
    },
  },
})
