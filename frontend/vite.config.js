import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// All connection details are env-driven; nothing is hard-coded.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react()],
    server: {
      port: Number(env.VITE_PORT || 5173),
      proxy: env.VITE_API_PROXY
        ? { '/api': { target: env.VITE_API_PROXY, changeOrigin: true } }
        : undefined
    }
  };
});
