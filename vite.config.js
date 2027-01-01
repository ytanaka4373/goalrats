import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: { __PHOTO_LIMIT_MB__: process.env.VERCEL === '1' ? 3 : 5 },
  build: { outDir: process.env.WISHBOOK_DIST || 'dist' },
});
