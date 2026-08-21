import { defineConfig } from 'vite';

export default defineConfig({
  envPrefix: ['VITE_', 'KANBAN_'],
  server: {
    port: 8080,
    strictPort: true
  },
  preview: {
    port: 8080,
    strictPort: true
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true
  }
});
