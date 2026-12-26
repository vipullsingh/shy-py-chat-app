import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The console reads the design tokens from ../design/tokens.json, so the dev server may read one level up.
export default defineConfig({
  plugins: [react()],
  server: { port: 5174, fs: { allow: ['..'] } },
});
