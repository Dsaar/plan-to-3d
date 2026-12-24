import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  worker: { format: 'es' },
  // Vite does not see this import until the worker starts, and would then
  // reload the page in the middle of the first upload. Prepare it up front.
  optimizeDeps: { include: ['@node-projects/acad-ts'] },
});
