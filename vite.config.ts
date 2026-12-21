import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: true,
    port: 5173,
  },
  build: {
    // three.js lives in its own lazily loaded chunk (Weapon3D) and is ~540 kB minified
    chunkSizeWarningLimit: 600,
  },
});
