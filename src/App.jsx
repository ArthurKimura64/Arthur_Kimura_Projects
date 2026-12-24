import { useEffect } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import HomePage from './pages/HomePage.jsx';
import FerramentasPage from './pages/FerramentasPage.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';
import { GAMES_URL } from './data/profile.js';

function ScrollToHash() {
  const { pathname, hash } = useLocation();

  useEffect(() => {
    if (hash) {
      const target = document.getElementById(hash.slice(1));
      if (target) {
        target.scrollIntoView({ behavior: 'smooth' });
        return;
      }
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [pathname, hash]);

  return null;
}

function RedirectToGames() {
  const { pathname, search, hash } = useLocation();

  useEffect(() => {
    const subpath = pathname.replace(/^\/jogos\/?/, '');
    const target = subpath ? `${GAMES_URL}/${subpath}${search}${hash}` : `${GAMES_URL}${search}${hash}`;
    window.location.replace(target);
  }, [pathname, search, hash]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-surface px-5 text-center text-ink">
      <p className="text-sm text-ink-muted">Redirecionando para a Área de Jogos...</p>
    </div>
  );
}

function StaticToolRedirect({ to }) {
  useEffect(() => {
    window.location.replace(to);
  }, [to]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-surface px-5 text-center text-ink">
      <p className="text-sm text-ink-muted">Abrindo ferramenta...</p>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <ScrollToHash />
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/ferramentas" element={<FerramentasPage />} />
          <Route path="/ferramentas/" element={<FerramentasPage />} />
          <Route path="/ferramentas/editor-de-pdf/*" element={<StaticToolRedirect to="/ferramentas/editor-de-pdf/" />} />
          <Route path="/ferramentas/editor-de-mapas/*" element={<StaticToolRedirect to="/ferramentas/editor-de-mapas/" />} />
          <Route path="/ferramentas/il2cpp-studio/*" element={<StaticToolRedirect to="/ferramentas/il2cpp-studio/" />} />
          <Route path="/ferramentas/extrator-de-il2cpp/*" element={<StaticToolRedirect to="/ferramentas/il2cpp-studio/" />} />
          <Route path="/app/ferramentas/editor-de-pdf/*" element={<StaticToolRedirect to="/ferramentas/editor-de-pdf/" />} />
          <Route path="/app/ferramentas/editor-de-mapas/*" element={<StaticToolRedirect to="/ferramentas/editor-de-mapas/" />} />
          <Route path="/app/ferramentas/extrator-de-il2cpp/*" element={<StaticToolRedirect to="/ferramentas/il2cpp-studio/" />} />
          <Route path="/jogos" element={<RedirectToGames />} />
          <Route path="/jogos/*" element={<RedirectToGames />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
