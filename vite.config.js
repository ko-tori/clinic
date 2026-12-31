import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: './',
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        admin: resolve(import.meta.dirname, 'admin/index.html'),
        login: resolve(import.meta.dirname, 'login/index.html'),
        profile: resolve(import.meta.dirname, 'profile/index.html'),
        requirements: resolve(import.meta.dirname, 'requirements/index.html'),
        rotations: resolve(import.meta.dirname, 'rotations/index.html'),
        scoreboard: resolve(import.meta.dirname, 'scoreboard/index.html'),
        wheel: resolve(import.meta.dirname, 'wheel/index.html'),
        feedback: resolve(import.meta.dirname, 'feedback/index.html'),
        feed: resolve(import.meta.dirname, 'feed/index.html'),
        opengym: resolve(import.meta.dirname, 'opengym/index.html'),
        opengymAdmin: resolve(import.meta.dirname, 'opengym/admin/index.html'),
        bingo: resolve(import.meta.dirname, 'bingo/index.html'),
      },
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (id.includes('@supabase')) return 'vendor-supabase';
          if (id.includes('lucide-react')) return 'vendor-icons';
          if (id.includes('react-dom') || id.includes('react')) return 'vendor-react';
        },
      },
    },
  },
});
