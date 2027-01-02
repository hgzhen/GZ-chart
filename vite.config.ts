import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      '/api/market': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: true,
      },
      '/api/tv': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: true,
      },
      '/api/ctrader': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: true,
      },
      '/api/auth': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: false,
      },
      '/api/sync': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: false,
      },
      '/api/app': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: true,
      },
      '/downloads': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: true,
      },
      '/ws/market': {
        target: 'ws://127.0.0.1:3001',
        ws: true,
      },
      '/ws/tv': {
        target: 'ws://127.0.0.1:3001',
        ws: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    target: 'esnext',
    minify: 'terser',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom'],
          vela: ['@luxalgo/vela', '@luxalgo/vela/workspace', '@luxalgo/vela/plugin'],
          pinets: ['@luxalgo/vela-pinets', 'pinets'],
        },
      },
    },
  },
});
