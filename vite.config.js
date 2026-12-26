import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

const localApiPlugin = (env) => ({
  name: 'local-vercel-api',
  configureServer(server) {
    // Make server-only keys available to local API handlers without exposing them to client
    if (env.GEMINI_API_KEY && !process.env.GEMINI_API_KEY) {
      process.env.GEMINI_API_KEY = env.GEMINI_API_KEY;
    }
    if (env.GROQ_API_KEY && !process.env.GROQ_API_KEY) {
      process.env.GROQ_API_KEY = env.GROQ_API_KEY;
    }
    if (env.SUPABASE_URL && !process.env.SUPABASE_URL) {
      process.env.SUPABASE_URL = env.SUPABASE_URL;
    }
    if (env.SUPABASE_SERVICE_ROLE_KEY && !process.env.SUPABASE_SERVICE_ROLE_KEY) {
      process.env.SUPABASE_SERVICE_ROLE_KEY = env.SUPABASE_SERVICE_ROLE_KEY;
    }
    if (env.SLIPOK_URL && !process.env.SLIPOK_URL) {
      process.env.SLIPOK_URL = env.SLIPOK_URL;
    }
    if (env.SLIPOK_API_KEY && !process.env.SLIPOK_API_KEY) {
      process.env.SLIPOK_API_KEY = env.SLIPOK_API_KEY;
    }
    if (env.OPENROUTER_API_KEY && !process.env.OPENROUTER_API_KEY) {
      process.env.OPENROUTER_API_KEY = env.OPENROUTER_API_KEY;
    }

    const routes = {
      '/api/ai-parse': () => import('./api/ai-parse.js'),
      '/api/read-slip': () => import('./api/read-slip.js'),
      '/api/auth-migrate': () => import('./api/auth-migrate.js'),
      '/api/verify-slip': () => import('./api/verify-slip.js'),
      '/api/admin-users': () => import('./api/admin-users.js'),
      '/api/openrouter-usage': () => import('./api/openrouter-usage.js'),
      '/api/switch-package': () => import('./api/switch-package.js'),
    };

    server.middlewares.use(async (req, res, next) => {
      const pathname = req.url?.split('?')[0];
      const loader = pathname && routes[pathname];
      if (!loader) return next();

      try {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const rawBody = Buffer.concat(chunks).toString('utf8');
        req.body = rawBody ? JSON.parse(rawBody) : {};

        const mockRes = {
          statusCode: 200,
          status(code) {
            this.statusCode = code;
            return this;
          },
          json(payload) {
            res.statusCode = this.statusCode;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(payload));
          }
        };

        const mod = await loader();
        await mod.default(req, mockRes);
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, error: err.message }));
      }
    });
  }
});

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react(), localApiPlugin(env)],
    server: {
      port: 5173,
      open: true
    }
  };
});
