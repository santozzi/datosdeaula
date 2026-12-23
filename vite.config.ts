import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // Solo afecta a `npm run dev`: en producción el proxy lo hace nginx.
  server: {
    port: 5183,
    proxy: {
      '/api/modelo': 'http://localhost:3011',
      '/api': 'http://localhost:3010',
    },
  },
})
