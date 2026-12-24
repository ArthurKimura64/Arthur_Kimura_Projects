import path from 'node:path';
import { fileURLToPath } from 'node:url';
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

    // Redireciona rotas legadas antigas para os novos caminhos independentes em /ferramentas/<slug>/
    for (const rule of LEGACY_REDIRECTS) {
      if (pathname === rule.prefix || pathname.startsWith(`${rule.prefix}/`)) {
        res.statusCode = 302;
        res.setHeader('Location', `${rule.target}${search}`);
        res.end();
        return;
      }
    }

    // Garante barra final nas ferramentas estáticas para que ./editor.css, ./styles.css e ./js/... resolvam certo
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

export default defineConfig({
  plugins: [react(), tailwindcss(), staticToolsRoutingPlugin()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
});
