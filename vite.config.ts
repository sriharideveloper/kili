import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { dispatchApi } from './server/sarvamApi.mjs';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  for (const [k, v] of Object.entries(env)) {
    if (k.startsWith('SARVAM_') && !(k in process.env)) {
      process.env[k] = v;
    }
  }

  return {
    plugins: [
      react(),
      {
        name: 'sarvam-api-proxy',
        configureServer(server) {
          server.middlewares.use(async (req, res, next) => {
            if (req.url && req.url.startsWith('/api/')) {
              const handled = await dispatchApi(req, res);
              if (handled) return;
            }
            next();
          });
        },
        configurePreviewServer(server) {
          server.middlewares.use(async (req, res, next) => {
            if (req.url && req.url.startsWith('/api/')) {
              const handled = await dispatchApi(req, res);
              if (handled) return;
            }
            next();
          });
        },
      },
    ],
    server: {
      host: true,
      port: 5173,
    },
    build: {
      target: 'es2022',
      rollupOptions: {
        output: {
          manualChunks: {
            react: ['react', 'react-dom'],
            mediapipe: ['@mediapipe/tasks-vision'],
          },
        },
      },
    },
  };
});
