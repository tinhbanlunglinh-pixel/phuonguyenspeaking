import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, loadEnv, type Plugin} from 'vite';

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, '.', '');
  // Chạy thử máy chủ chấm /api/grade và /api/grade-sentence ngay trong `npm run dev` (key đặt ở .env.local: GEMINI_API_KEYS=...)
  const devApi: Plugin = {
    name: 'dev-api-grade',
    configureServer(server) {
      if (env.GEMINI_API_KEYS) process.env.GEMINI_API_KEYS = env.GEMINI_API_KEYS;
      for (const name of ['grade', 'grade-sentence']) {
        server.middlewares.use(`/api/${name}`, async (req, res) => {
          let raw = '';
          for await (const ch of req) raw += ch;
          const out = {
            statusCode: 200,
            setHeader: (k: string, v: string) => res.setHeader(k, v),
            status(c: number) { this.statusCode = c; return this; },
            json(o: unknown) { res.statusCode = this.statusCode; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); },
          };
          try {
            const mod = await server.ssrLoadModule(`/api/${name}.ts`);
            await mod.default({ method: req.method, body: raw }, out);
          } catch (e: any) {
            res.statusCode = 500; res.end(JSON.stringify({ error: String(e?.message || e) }));
          }
        });
      }
    },
  };
  return {
    plugins: [react(), tailwindcss(), devApi],
    define: {
      'process.env.GEMINI_API_KEY': JSON.stringify(env.GEMINI_API_KEY),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
    },
  };
});
