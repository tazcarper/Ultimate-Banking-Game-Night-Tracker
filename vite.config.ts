import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `--mode single` inlines everything into one index.html (used for the shareable preview).
export default defineConfig(({ mode }) => ({
  plugins: mode === 'single' ? [react(), viteSingleFile()] : [react()],
  // Absolute asset paths so /game/<name> pages load them; the single file needs none.
  base: mode === 'single' ? './' : '/',
  build: { outDir: mode === 'single' ? 'dist-single' : 'dist' },
}));
