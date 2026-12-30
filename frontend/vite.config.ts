import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': 'http://127.0.0.1:8000' } },
  // MapLibre is about 1 MB on its own. It loads as a separate file after the form is on screen.
  build: { chunkSizeWarningLimit: 1200 },
})
