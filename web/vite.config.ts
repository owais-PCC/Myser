import { join } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': join(import.meta.dirname, 'src'), '@api': join(import.meta.dirname, '../api/src/ledger') } },
  // The API only accepts this origin, so fail instead of moving to another port.
  server: { port: 5173, strictPort: true, fs: { allow: ['.', '../api/src/ledger'] } },
});
