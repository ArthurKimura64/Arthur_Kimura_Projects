import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const STATIC_TOOLS = ['editor-de-pdf', 'editor-de-mapas', 'il2cpp-studio'];

const LEGACY_REDIRECTS = [
  { prefix: '/ferramentas/extrator-de-il2cpp', target: '/ferramentas/il2cpp-studio/' },
  { prefix: '/app/ferramentas/editor-de-pdf', target: '/ferramentas/editor-de-pdf/' },
  { prefix: '/app/ferramentas/editor-de-mapas', target: '/ferramentas/editor-de-mapas/' },
  { prefix: '/app/ferramentas/extrator-de-il2cpp', target: '/ferramentas/il2cpp-studio/' },
  { prefix: '/app/ferramentas/il2cpp-studio', target: '/ferramentas/il2cpp-studio/' },
];

function createStaticToolsMiddleware() {
  return (req, res, next) => {
    const rawUrl = req.url || '/';
    const qIdx = rawUrl.indexOf('?');
    const pathname = qIdx >= 0 ? rawUrl.slice(0, qIdx) : rawUrl;
    const search = qIdx >= 0 ? rawUrl.slice(qIdx) : '';

    for (const rule of LEGACY_REDIRECTS) {
      if (pathname === rule.prefix || pathname.startsWith(`${rule.prefix}/`)) {
        res.statusCode = 302;
        res.setHeader('Location', `${rule.target}${search}`);
        res.end();
        return;
      }
    }

    for (const slug of STATIC_TOOLS) {
      const noSlash = `/ferramentas/${slug}`;
      const withSlash = `${noSlash}/`;
      if (pathname === noSlash) {
        res.statusCode = 302;
        res.setHeader('Location', `${withSlash}${search}`);
        res.end();
        return;
      }
      if (pathname === withSlash) {
        req.url = `${withSlash}index.html${search}`;
        return next();
      }
    }

    return next();
  };
}

function staticToolsRoutingPlugin() {
  const middleware = createStaticToolsMiddleware();
  return {
    name: 'static-tools-routing',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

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
        const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost:5173'}`);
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

export default defineConfig({
  plugins: [react(), tailwindcss(), staticToolsRoutingPlugin(), localVercelApiPlugin()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  envPrefix: ['VITE_', 'NEXT_PUBLIC_'],
});