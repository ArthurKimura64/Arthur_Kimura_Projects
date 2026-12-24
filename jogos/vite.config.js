import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    if (!key || process.env[key] !== undefined) continue;
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    process.env[key] = val;
  }
}

function loadLocalEnv() {
  parseEnvFile(path.resolve(__dirname, '.env.local'));
  parseEnvFile(path.resolve(__dirname, '.env'));
  // Fallback para quem ainda mantém o .env.local antigo na raiz durante a transição
  parseEnvFile(path.resolve(__dirname, '..', '.env.local'));
}

function resolveApiHandlerFile(pathname) {
  const clean = pathname.replace(/^\/+|\/+$/g, '');
  if (!clean.startsWith('api/bounty')) return null;

  const base = path.resolve(__dirname, clean);
  const apiRoot = path.resolve(__dirname, 'api');
  if (!base.startsWith(apiRoot)) return null;

  const candidates = [`${base}.js`, path.join(base, 'index.js')];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

function readNodeBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function localVercelApiPlugin() {
  return {
    name: 'local-vercel-api',
    configureServer(server) {
      loadLocalEnv();

      server.middlewares.use(async (req, res, next) => {
        const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost:5174'}`);
        if (!reqUrl.pathname.startsWith('/api/')) {
          return next();
        }

        const handlerFile = resolveApiHandlerFile(reqUrl.pathname);
        if (!handlerFile) {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: false, error: { code: 'NOT_FOUND', message: 'Endpoint não encontrado.' } }));
          return;
        }

        try {
          const modUrl = `${pathToFileURL(handlerFile).href}?t=${fs.statSync(handlerFile).mtimeMs}`;
          const mod = await import(modUrl);
          const method = (req.method || 'GET').toUpperCase();
          const handler = mod[method];

          if (typeof handler !== 'function') {
            res.statusCode = 405;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: `Método ${method} não suportado.` } }));
            return;
          }

          const headers = new Headers();
          for (const [key, value] of Object.entries(req.headers)) {
            if (Array.isArray(value)) {
              for (const v of value) headers.append(key, v);
            } else if (value !== undefined) {
              headers.set(key, value);
            }
          }

          const hasBody = method !== 'GET' && method !== 'HEAD';
          const bodyBuffer = hasBody ? await readNodeBody(req) : undefined;
          const webReq = new Request(reqUrl.toString(), {
            method,
            headers,
            body: hasBody && bodyBuffer?.length ? bodyBuffer : undefined,
          });

          const webRes = await handler(webReq);
          res.statusCode = webRes.status;
          webRes.headers.forEach((value, key) => {
            res.setHeader(key, value);
          });
          const out = Buffer.from(await webRes.arrayBuffer());
          res.end(out);
        } catch (err) {
          console.error('[local-vercel-api]', err);
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: false, error: { code: 'SERVER_ERROR', message: err?.message || 'Erro interno.' } }));
        }
      });
    },
  };
}

const hasLocalEnv =
  fs.existsSync(path.resolve(__dirname, '.env.local')) ||
  fs.existsSync(path.resolve(__dirname, '.env'));

export default defineConfig({
  plugins: [react(), tailwindcss(), localVercelApiPlugin()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  server: {
    port: 5174,
  },
  envDir: hasLocalEnv ? __dirname : path.resolve(__dirname, '..'),
  envPrefix: ['VITE_', 'NEXT_PUBLIC_'],
});
