import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import GamesHubPage from './pages/GamesHubPage.jsx';
import LoginPage from './pages/LoginPage.jsx';
import BountyTabletPage from './pages/BountyTabletPage.jsx';
import { GAMES } from './data/games.js';

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<GamesHubPage games={GAMES} />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/bounty-tablet" element={<BountyTabletPage />} />
        {/* Redirecionamentos de compatibilidade para bookmarks antigos com /jogos */}
        <Route path="/jogos" element={<Navigate to="/" replace />} />
        <Route path="/jogos/login" element={<Navigate to="/login" replace />} />
        <Route path="/jogos/bounty-tablet" element={<Navigate to="/bounty-tablet" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
