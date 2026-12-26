import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  worker: { format: 'es' },
  // Vite does not see these imports until the worker or the 3D view starts, and would
  // then reload the page in the middle of the first upload. Prepare them up front.
  optimizeDeps: {
    include: [
      '@node-projects/acad-ts',
      'three',
      'three/addons/controls/OrbitControls.js',
      'three/addons/lighting/LightProbeGridWebGL.js',
      'three/addons/objects/Reflector.js',
      'three/addons/renderers/CSS2DRenderer.js',
      'three/addons/utils/BufferGeometryUtils.js',
    ],
  },
});