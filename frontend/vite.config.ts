import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173, strictPort: true },
  build: {
    rolldownOptions: {
      output: {
        // Libraries change far less often than the app, so they get files of their own that stay cached.
        codeSplitting: { groups: [
          { name: 'react', test: /node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler|@tanstack)[\\/]/, priority: 2 },
          { name: 'astryx', test: /node_modules[\\/](@astryxdesign|@stylexjs)[\\/]/, priority: 1 },
        ] },
      },
    },
  },
})
