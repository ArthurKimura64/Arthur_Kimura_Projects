import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AuthModal from './features/auth/AuthModal';
import UserMenu from './features/auth/UserMenu';
import UpdateNotesBar from './features/changelog/UpdateNotesBar';
import { useAuthSession } from './hooks/useAuthSession';
import { useTheme } from './hooks/useTheme';
import { useToast } from './hooks/useToast';
import { RoomService } from './services/roomService';
import { adaptGameData, adaptLocalization } from './utils/gameDataAdapter';
import { PlayerPersistence } from './utils/playerPersistence';
import { hydrateSelections, serializeSelections } from './utils/playerStateCodec';
import { getPathForView, getRouteFromPath } from './utils/viewRoutes';

const CharacterSelection = lazy(() => import('./features/character/CharacterSelection'));
const CharacterBuilder = lazy(() => import('./features/character/CharacterBuilder'));
const CharacterSheet = lazy(() => import('./features/character/CharacterSheet'));
const RoomLobby = lazy(() => import('./features/lobby/RoomLobby'));
const RoomView = lazy(() => import('./features/room/RoomView'));
const StatsPage = lazy(() => import('./features/stats/StatsPage'));
const RankingPage = lazy(() => import('./features/profile/RankingPage'));
const TestRunnerPage = lazy(() => import('./features/admin-tests/TestRunnerPage'));
const AdminPage = lazy(() => import('./features/admin/AdminPage'));
const MapEditorPage = lazy(() => import('./features/map-editor/MapEditorPage'));

const LoadingFallback = ({ message = 'Carregando...' }) => (
  <main className="min-h-screen w-full flex items-center justify-center p-4">
    <div className="text-center" role="status" aria-live="polite">
      <span className="kod-spinner w-8 h-8 text-kod-primary" aria-hidden="true" />
      <span className="sr-only">{message}</span>
      <p className="mt-3 text-sm text-kod-main">{message}</p>
    </div>
  </main>
);

function App() {
  const [gameData, setGameData] = useState(null);
  const [localization, setLocalization] = useState(null);
  const [gameDataError, setGameDataError] = useState(null);

  const loadStaticGameData = useCallback(async () => {
    setGameDataError(null);
    try {
      const [gameRes, locRes] = await Promise.all([
        fetch('/GameEconomyData.json'),
        fetch('/LocalizationPortuguese.json')
      ]);
      if (!gameRes.ok || !locRes.ok) {
        throw new Error('Não foi possível baixar os arquivos de dados do jogo.');
      }
      const [rawGameData, rawLocalization] = await Promise.all([gameRes.json(), locRes.json()]);
      setGameData(adaptGameData(rawGameData));
      setLocalization(adaptLocalization(rawLocalization));
    } catch (error) {
      console.error('Erro ao carregar dados do jogo:', error);
      setGameDataError(error.message || 'Falha ao carregar os dados do jogo.');
    }
  }, []);

  const initialRoute = useMemo(() => getRouteFromPath(window.location.pathname), []);

  const [currentView, setCurrentView] = useState(initialRoute.view);
  const [inviteRoomCode, setInviteRoomCode] = useState(initialRoute.inviteRoomCode);
  const [selectedActor, setSelectedActor] = useState(null);
  const [characterSelections, setCharacterSelections] = useState(null);
  const [currentRoom, setCurrentRoom] = useState(null);
  const [currentPlayer, setCurrentPlayer] = useState(null);
  const [roomInternalView, setRoomInternalView] = useState('selection');
  const [loading, setLoading] = useState(false);
  const [isRestoringState, setIsRestoringState] = useState(false);
  const [statsTargetUserId, setStatsTargetUserId] = useState(null);
  const [statsReturnView, setStatsReturnView] = useState('menu');
  const roomBackInterceptRef = useRef(null);
  const [displayNameOverride, setDisplayNameOverride] = useState(null);

  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authModalMode, setAuthModalMode] = useState('login');

  const isPopStateNavRef = useRef(false);
  const currentRoomRef = useRef(currentRoom);
  currentRoomRef.current = currentRoom;

  const [initialPrivateState, setInitialPrivateState] = useState(null);
  const hasAttemptedRestoreRef = useRef(false);

  const { showToast } = useToast();
  const handlePasswordRecovery = useCallback(() => {
    setAuthModalMode('changePassword');
    setShowAuthModal(true);
    showToast('Link de recuperação validado! Defina sua nova senha.', 'info');
  }, [showToast]);

  const {
    currentUser,
    userProfile,
    authLoading,
    handleAuthSuccess: onSessionAuthenticated,
    clearAuthState,
    updateProfileThemeLocally
  } = useAuthSession({ showToast, onPasswordRecovery: handlePasswordRecovery });

  const effectiveProfile = useMemo(() => {
    if (!userProfile) return null;
    return displayNameOverride ? { ...userProfile, display_name: displayNameOverride } : userProfile;
  }, [userProfile, displayNameOverride]);

  const {
    userTheme,
    themePrefs,
    handleThemeChange,
    handleUpdateThemePrefs,
    handleResetThemePrefs,
    resetTheme
  } = useTheme({
    currentUser,
    userProfile,
    onThemeSaved: updateProfileThemeLocally
  });

  // ==================== HISTÓRICO DO NAVEGADOR ====================

  useEffect(() => {
    window.history.replaceState(
      { kodView: initialRoute.view },
      '',
      window.location.pathname + window.location.search
    );

    const handlePopState = (event) => {
      if (currentRoomRef.current) {
        window.history.pushState({ kodView: 'room' }, '', `/sala/${currentRoomRef.current.id}`);
        if (roomBackInterceptRef.current?.()) {
          return;
        }
        showToast("Use o botão 'Sair da Sala' para sair da sala.", 'info');
        return;
      }

      const targetView = event.state?.kodView || getRouteFromPath(window.location.pathname).view || 'menu';
      isPopStateNavRef.current = true;

      if (targetView === 'menu') {
        setStatsTargetUserId(null);
      } else if (targetView === 'selection') {
        setSelectedActor(null);
        setCharacterSelections(null);
      }

      setCurrentView(targetView === 'room' ? 'menu' : targetView);
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [initialRoute.view, showToast]);

  useEffect(() => {
    if (isPopStateNavRef.current) {
      isPopStateNavRef.current = false;
      return;
    }
    if (currentView === 'menu' && inviteRoomCode) return;

    const targetPath = getPathForView(currentView, currentRoom?.id);
    if (window.history.state?.kodView !== currentView || window.location.pathname !== targetPath) {
      window.history.pushState({ kodView: currentView }, '', targetPath);
    }
  }, [currentView, currentRoom?.id, inviteRoomCode]);

  // ==================== PERSISTÊNCIA ====================

  const saveCompleteState = useCallback(async () => {
    if (!currentRoom || !currentPlayer) return;
    const completeState = {
      currentView,
      roomInternalView,
      selectedActorId: selectedActor?.ID || null,
      characterSelections: serializeSelections(characterSelections),
      timestamp: new Date().toISOString()
    };

    PlayerPersistence.saveAppState(completeState);

    if (roomInternalView !== 'building') {
      await RoomService.updatePlayerAppState(currentPlayer.id, completeState, currentUser?.id || null);
    }
  }, [
    currentView,
    roomInternalView,
    selectedActor?.ID,
    characterSelections,
    currentRoom,
    currentPlayer,
    currentUser?.id
  ]);

  const saveSoloState = useCallback(() => {
    const nonSoloViews = ['menu', 'lobby', 'profile', 'ranking', 'stats', 'admin', 'admin-tests', 'map-editor'];
    if (currentRoom || currentPlayer || nonSoloViews.includes(currentView)) return;

    PlayerPersistence.saveAppState({
      currentView,
      selectedActorId: selectedActor?.ID || null,
      characterSelections: serializeSelections(characterSelections),
      timestamp: new Date().toISOString(),
      isSoloMode: true
    });
  }, [currentView, selectedActor?.ID, characterSelections, currentRoom, currentPlayer]);

  const handleReconnectPlayer = useCallback(
    async (savedData, savedAppState, loadedGameData = null, loadedLocalization = null) => {
      const loc = loadedLocalization || localization;
      const dataToUse = loadedGameData || gameData;
      try {
        setLoading(true);
        setIsRestoringState(true);

        const roomResult = await RoomService.getRoomById(savedData.room.id);
        if (roomResult.notFound) {
          PlayerPersistence.clearPlayerData();
          setInviteRoomCode('');
          window.history.replaceState({ kodView: 'menu' }, '', '/');
          setCurrentView('menu');
          showToast(
            loc?.['UI.Error.RoomUnavailable'] ||
              'A sala não está mais disponível. Voltando ao menu principal.',
            'warning'
          );
          return;
        }
        if (!roomResult.success || !roomResult.room) {
          showToast(
            loc?.['UI.Error.ReconnectError'] || 'Erro ao tentar reconectar. Verifique sua conexão.',
            'warning'
          );
          return;
        }

        const reconnectResult = await RoomService.reconnectPlayer(savedData.player.id);
        if (!reconnectResult.success) {
          showToast(
            loc?.['UI.Error.ReconnectFailed'] || 'Não foi possível reconectar. Voltando ao menu principal.',
            'error'
          );
          PlayerPersistence.clearPlayerData();
          setCurrentView('menu');
          return;
        }

        const privateRes = await RoomService.getPrivateState(savedData.player.id);
        const priv = privateRes.success ? privateRes.data : null;
        setInitialPrivateState(priv);

        setCurrentRoom(roomResult.room);
        setCurrentPlayer(reconnectResult.player);

        let stateToRestore = null;
        if (priv?.app_state?.timestamp) {
          stateToRestore = priv.app_state;
        } else if (priv?.actor_id || reconnectResult.player.actor_id) {
          stateToRestore = {
            selectedActorId: priv?.actor_id || reconnectResult.player.actor_id,
            characterSelections: priv?.selections || {},
            roomInternalView: reconnectResult.player.status === 'creating' ? 'building' : 'sheet',
            currentView: 'room'
          };
        } else if (reconnectResult.player.app_state?.timestamp) {
          stateToRestore = reconnectResult.player.app_state;
        } else if (savedAppState) {
          stateToRestore = savedAppState;
        }

        if (stateToRestore) {
          const actorId =
            stateToRestore.selectedActorId ||
            priv?.actor_id ||
            reconnectResult.player.actor_id ||
            stateToRestore.selectedActor?.ID;

          if (actorId && dataToUse?.ActorDefinitions) {
            const foundActor = dataToUse.ActorDefinitions.find((a) => a.ID === actorId);
            setSelectedActor(foundActor || null);
          }

          const rawSel = stateToRestore.characterSelections || priv?.selections;
          if (rawSel && Object.keys(rawSel).length > 0) {
            setCharacterSelections(hydrateSelections(rawSel, dataToUse));
          }

          const rawInternalView = stateToRestore.roomInternalView || 'selection';
          setRoomInternalView(rawInternalView === 'lobby' ? 'selection' : rawInternalView);
        } else {
          setRoomInternalView('selection');
        }

        setInviteRoomCode('');
        setCurrentView('room');
        window.history.pushState({ kodView: 'room' }, '', `/sala/${roomResult.room.id}`);
        PlayerPersistence.savePlayerData(reconnectResult.player, roomResult.room);
      } catch (error) {
        console.error('Erro na reconexão:', error);
        showToast(
          loc?.['UI.Error.ReconnectError'] || 'Erro ao tentar reconectar. Verifique sua conexão.',
          'error'
        );
      } finally {
        setLoading(false);
        setIsRestoringState(false);
      }
    },
    [gameData, localization, showToast]
  );

  useEffect(() => {
    if (isRestoringState) return;
    const timeoutId = setTimeout(() => {
      if (currentRoom && currentPlayer) saveCompleteState();
      else saveSoloState();
    }, 300);
    return () => clearTimeout(timeoutId);
  }, [
    currentView,
    roomInternalView,
    selectedActor,
    characterSelections,
    currentRoom,
    currentPlayer,
    isRestoringState,
    saveCompleteState,
    saveSoloState
  ]);

  useEffect(() => {
    if (!PlayerPersistence.isSameSession()) {
      PlayerPersistence.generateSessionId();
    }
    loadStaticGameData();
  }, [loadStaticGameData]);

  useEffect(() => {
    if (authLoading || !gameData || !localization) return;
    if (!currentUser) {
      hasAttemptedRestoreRef.current = false;
      return;
    }
    if (hasAttemptedRestoreRef.current) return;
    if (initialRoute.view === 'admin' || initialRoute.view === 'admin-tests' || initialRoute.view === 'map-editor') {
      return;
    }
    hasAttemptedRestoreRef.current = true;

    const savedData = PlayerPersistence.getPlayerData();
    const savedAppState = PlayerPersistence.getAppState();

    if (inviteRoomCode && (!savedData || String(savedData.room?.id) !== String(inviteRoomCode))) {
      RoomService.findExistingPlayer(inviteRoomCode, '').then((existingRes) => {
        if (existingRes.success && existingRes.player) {
          handleReconnectPlayer(
            { player: existingRes.player, room: { id: inviteRoomCode, name: '' } },
            null,
            gameData,
            localization
          );
        } else {
          setCurrentView('lobby');
        }
      });
      return;
    }

    if (savedData && PlayerPersistence.validateSavedData()) {
      PlayerPersistence.validateSessionWithServer().then((isValid) => {
        if (isValid) {
          handleReconnectPlayer(savedData, savedAppState, gameData, localization);
        }
      });
    } else if (
      savedAppState?.isSoloMode &&
      (initialRoute.view === 'menu' || initialRoute.view === 'selection')
    ) {
      setIsRestoringState(true);
      const actorId = savedAppState.selectedActorId || savedAppState.selectedActor?.ID;
      if (actorId && gameData.ActorDefinitions) {
        const foundActor = gameData.ActorDefinitions.find((a) => a.ID === actorId);
        setSelectedActor(foundActor || null);
      }
      if (savedAppState.characterSelections) {
        setCharacterSelections(hydrateSelections(savedAppState.characterSelections, gameData));
      }
      if (savedAppState.currentView) {
        setCurrentView(savedAppState.currentView);
      }
      setTimeout(() => setIsRestoringState(false), 100);
    }
  }, [authLoading, currentUser, gameData, localization, handleReconnectPlayer, inviteRoomCode, initialRoute.view]);

  // ==================== HANDLERS DE NAVEGAÇÃO ====================

  const handleAuthSuccess = (user) => {
    onSessionAuthenticated(user);
    setDisplayNameOverride(null);
    setSelectedActor(null);
    setCharacterSelections(null);
    PlayerPersistence.clearAppState();

    const preservedViews = ['admin', 'admin-tests', 'map-editor', 'ranking', 'stats', 'profile'];
    if (!preservedViews.includes(currentView) && !inviteRoomCode) {
      setCurrentView('menu');
    }
  };

  const handleLogout = () => {
    PlayerPersistence.clearPlayerData();
    setInitialPrivateState(null);
    clearAuthState();
    resetTheme();
    setDisplayNameOverride(null);
    setCurrentRoom(null);
    setCurrentPlayer(null);
    setSelectedActor(null);
    setCharacterSelections(null);
    setRoomInternalView('selection');
    setCurrentView('menu');
    setInviteRoomCode('');
    const protectedViews = ['admin', 'admin-tests', 'profile'];
    if (protectedViews.includes(currentView)) {
      window.history.replaceState({ kodView: 'menu' }, '', '/');
      setCurrentView('menu');
    }
  };

  const handleMenuNavigate = useCallback(
    (targetView) => {
      if (targetView === 'profile' && currentUser?.id) {
        setStatsReturnView('menu');
        setStatsTargetUserId(currentUser.id);
        setCurrentView('stats');
        return;
      }
      if (targetView === 'stats') {
        setStatsReturnView('menu');
        setStatsTargetUserId(null);
      }
      setCurrentView(targetView);
    },
    [currentUser?.id]
  );

  const handleProfileUpdated = useCallback((updatedProfile) => {
    if (updatedProfile?.display_name) {
      setDisplayNameOverride(updatedProfile.display_name);
    }
  }, []);

  const handleCreateRoom = async (roomName, masterName) => {
    setLoading(true);
    const result = await RoomService.createRoomWithHost(roomName, masterName);

    if (result.success && result.room && result.player) {
      setInitialPrivateState(null);
      setCurrentRoom(result.room);
      setCurrentPlayer(result.player);
      setRoomInternalView('selection');
      setCurrentView('room');
      PlayerPersistence.savePlayerData(result.player, result.room);
      setInviteRoomCode('');
      window.history.pushState({ kodView: 'room' }, '', `/sala/${result.room.id}`);
    } else {
      showToast((localization?.['UI.Error.CreateRoom'] || 'Erro ao criar sala: ') + result.error, 'error');
    }
    setLoading(false);
  };

  const handleJoinRoom = async (roomId, playerName) => {
    setInitialPrivateState(null);
    setLoading(true);
    const result = await RoomService.joinRoom(roomId, playerName, null, false, currentUser?.id || null);

    if (result.success) {
      const roomObj = result.room || (await RoomService.getRoomById(roomId)).room;
      if (roomObj) {
        const hasExistingProgress = Boolean(
          result.player?.actor_id ||
            result.player?.character_name ||
            (result.player?.status && result.player.status !== 'selecting')
        );

        if (hasExistingProgress) {
          await handleReconnectPlayer({ player: result.player, room: roomObj }, null, gameData, localization);
          return;
        }

        setSelectedActor(null);
        setCharacterSelections(null);
        setCurrentRoom(roomObj);
        setCurrentPlayer(result.player);
        setRoomInternalView('selection');
        setCurrentView('room');
        PlayerPersistence.savePlayerData(result.player, roomObj);
        setInviteRoomCode('');
        window.history.pushState({ kodView: 'room' }, '', `/sala/${roomId}`);
      } else {
        showToast(localization?.['UI.Error.RoomNotFound'] || 'Sala não encontrada ou inativa', 'error');
      }
    } else {
      showToast((localization?.['UI.Error.JoinRoom'] || 'Erro ao entrar na sala: ') + result.error, 'error');
    }
    setLoading(false);
  };

  const handleLeaveRoom = useCallback(() => {
    PlayerPersistence.clearPlayerData();
    setInitialPrivateState(null);
    setCurrentRoom(null);
    setCurrentPlayer(null);
    setSelectedActor(null);
    setCharacterSelections(null);
    setRoomInternalView('selection');
    setCurrentView('menu');
    setInviteRoomCode('');
    window.history.replaceState({ kodView: 'menu' }, '', '/');
  }, []);

  const handleRoomStateChange = useCallback(
    ({ roomInternalView: nextView, selectedActor: nextActor, characterSelections: nextSelections }) => {
      if (nextView !== undefined) setRoomInternalView(nextView);
      if (nextActor !== undefined) setSelectedActor(nextActor);
      if (nextSelections !== undefined) setCharacterSelections(nextSelections);
    },
    []
  );

  const handleSoloCharacterSelect = (actor) => {
    localStorage.removeItem('killOrDie_soloSheetState');
    setSelectedActor(actor);
    setCharacterSelections({});
    setCurrentView('builder');
  };

  const handleSoloCharacterCreate = (selections) => {
    setCharacterSelections(selections);
    setCurrentView('sheet');
  };

  const handleSoloReset = () => {
    localStorage.removeItem('killOrDie_soloSheetState');
    setCurrentView('menu');
    setSelectedActor(null);
    setCharacterSelections(null);
    setCurrentRoom(null);
    setCurrentPlayer(null);
    PlayerPersistence.clearAppState();
  };

  // ==================== TELAS DE CARREGAMENTO E LOGIN ====================

  if (authLoading) {
    return <LoadingFallback message={localization?.['UI.Loading.Game'] || 'Verificando sessão...'} />;
  }

  if (!currentUser) {
    return (
      <main className="min-h-screen w-full flex items-center justify-center px-4 py-8">
        <AuthModal
          show={showAuthModal}
          onClose={() => {
            setShowAuthModal(false);
            setAuthModalMode('login');
          }}
          onAuthSuccess={handleAuthSuccess}
          initialMode={authModalMode}
          localization={localization}
        />

        <section className="w-full max-w-sm text-center" aria-label="Acesso à conta">
          <img
            src="/KillOrDieLogo.png"
            alt="Kill or Die"
            className="mx-auto block rounded-xl mb-5 max-h-[clamp(110px,24vh,220px)] w-auto"
          />
          <h1 className="text-3xl font-bold text-white mb-2">Kill or Die</h1>
          <p className="text-sm text-kod-muted mb-6">
            {localization?.['UI.Auth.LoginPrompt'] || 'Faça login ou crie uma conta para jogar'}
          </p>
          <div className="flex flex-col gap-3">
            <button
              type="button"
              className="kod-btn kod-btn-lg kod-btn-primary w-full"
              onClick={() => {
                setAuthModalMode('login');
                setShowAuthModal(true);
              }}
            >
              {localization?.['UI.Auth.LoginButton'] || '🔑 Entrar'}
            </button>
            <button
              type="button"
              className="kod-btn kod-btn-lg kod-btn-outline w-full"
              onClick={() => {
                setAuthModalMode('register');
                setShowAuthModal(true);
              }}
            >
              {localization?.['UI.Auth.RegisterButton'] || '📝 Criar Conta'}
            </button>
          </div>
        </section>
      </main>
    );
  }

  if (gameDataError) {
    return (
      <main className="min-h-screen w-full flex items-center justify-center p-4">
        <section
          className="kod-card border-2 border-kod-danger p-6 text-center w-full max-w-[460px]"
          aria-label="Erro ao carregar dados"
        >
          <h1 className="text-lg font-bold text-kod-danger mb-2">⚠️ Erro ao carregar o jogo</h1>
          <p className="text-sm text-kod-main mb-4">{gameDataError}</p>
          <button
            type="button"
            className="kod-btn kod-btn-sm kod-btn-primary px-5"
            onClick={loadStaticGameData}
          >
            🔄 Tentar novamente
          </button>
        </section>
      </main>
    );
  }

  if (!gameData || !localization) {
    return <LoadingFallback message={localization?.['UI.Loading.Game'] || 'Carregando dados do jogo...'} />;
  }

  if (loading) {
    return <LoadingFallback message={localization?.['UI.Loading.Processing'] || 'Processando...'} />;
  }

  // ==================== MAPA DE TELAS (USUÁRIO LOGADO) ====================

  return (
    <main className="min-h-screen w-full px-2 sm:px-4">
      <AuthModal
        show={showAuthModal}
        onClose={() => {
          setShowAuthModal(false);
          setAuthModalMode('login');
        }}
        onAuthSuccess={handleAuthSuccess}
        initialMode={authModalMode}
        localization={localization}
      />

      {currentView === 'menu' && (
        <div className="max-w-3xl mx-auto pb-10">
          <header className="flex items-center justify-between gap-2 py-3">
            <UpdateNotesBar />

            <nav aria-label="Menu do usuário">
              <UserMenu
                user={currentUser}
                profile={effectiveProfile}
                onLogout={handleLogout}
                onNavigate={handleMenuNavigate}
                onChangePassword={() => {
                  setAuthModalMode('changePassword');
                  setShowAuthModal(true);
                }}
                currentTheme={userTheme}
                themePrefs={themePrefs}
                onThemeChange={handleThemeChange}
                onUpdateThemePrefs={handleUpdateThemePrefs}
                onResetThemePrefs={handleResetThemePrefs}
                localization={localization}
              />
            </nav>
          </header>

          <section className="text-center mt-2 mb-8" aria-label="Apresentação do jogo">
            <img
              src="/KillOrDieLogo.png"
              alt="Kill or Die"
              className="mx-auto block rounded-xl my-3 max-h-[clamp(110px,24vh,240px)] w-auto"
            />
            <h1 className="text-3xl sm:text-4xl font-bold text-white mb-1">Kill or Die</h1>
            <p className="text-base sm:text-lg text-kod-muted">
              {localization['UI.Menu.ChooseMode'] || 'Escolha como jogar!'}
            </p>
          </section>

          <nav className="max-w-md mx-auto flex flex-col gap-3" aria-label="Modos de jogo">
            <button
              type="button"
              className="kod-btn kod-btn-lg kod-btn-primary w-full"
              onClick={() => setCurrentView('lobby')}
            >
              {localization['UI.Menu.Multiplayer'] || '🎮 Modo Multiplayer'}
            </button>
            <button
              type="button"
              className="kod-btn kod-btn-lg kod-btn-success w-full"
              onClick={() => setCurrentView('selection')}
            >
              {localization['UI.Menu.Solo'] || '👤 Modo Solo'}
            </button>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                className="kod-btn kod-btn-outline border-kod-warning/70 text-kod-warning hover:bg-kod-warning/15 w-full py-2.5"
                onClick={() => setCurrentView('ranking')}
              >
                {localization['UI.Menu.Ranking'] || '🏆 Ranking'}
              </button>
              <button
                type="button"
                className="kod-btn kod-btn-outline border-kod-info/70 text-kod-info hover:bg-kod-info/15 w-full py-2.5"
                onClick={() => {
                  setStatsReturnView('menu');
                  setStatsTargetUserId(null);
                  setCurrentView('stats');
                }}
              >
                📈 Estatísticas
              </button>
            </div>
          </nav>
        </div>
      )}

      {currentView === 'lobby' && (
        <Suspense fallback={<LoadingFallback />}>
          <RoomLobby
            onCreateRoom={handleCreateRoom}
            onJoinRoom={handleJoinRoom}
            onBack={() => {
              setInviteRoomCode('');
              window.history.replaceState({ kodView: 'menu' }, '', '/');
              setCurrentView('menu');
            }}
            onGoSolo={() => setCurrentView('selection')}
            localization={localization}
            defaultPlayerName={
              effectiveProfile?.display_name || currentUser?.user_metadata?.display_name || ''
            }
            initialRoomCode={inviteRoomCode}
          />
        </Suspense>
      )}

      {currentView === 'room' && currentRoom && currentPlayer && (
        <Suspense fallback={<LoadingFallback />}>
          <RoomView
            room={currentRoom}
            currentPlayer={currentPlayer}
            gameData={gameData}
            localization={localization}
            onLeaveRoom={handleLeaveRoom}
            initialInternalView={roomInternalView}
            initialActor={selectedActor}
            initialSelections={characterSelections}
            initialPrivateState={initialPrivateState}
            onStateChange={handleRoomStateChange}
            backInterceptRef={roomBackInterceptRef}
          />
        </Suspense>
      )}

      {currentView === 'selection' && (
        <div className="max-w-6xl mx-auto py-4">
          <header className="text-center mb-5">
            <img
              src="/KillOrDieLogo.png"
              alt="Kill or Die"
              className="mx-auto block rounded-xl my-2 max-h-[clamp(90px,18vh,170px)] w-auto"
            />
            <h1 className="text-2xl sm:text-3xl font-bold text-white mb-1">Kill or Die</h1>
            <p className="text-sm sm:text-base text-kod-muted mb-3">
              {localization['UI.Selection.ChooseCharacter'] || 'Escolha seu personagem!'}
            </p>
            <button
              type="button"
              className="kod-btn kod-btn-sm kod-btn-outline"
              onClick={() => setCurrentView('menu')}
            >
              {localization['UI.Navigation.BackToMenu'] || '← Voltar ao Menu'}
            </button>
          </header>
          <Suspense fallback={<LoadingFallback />}>
            <CharacterSelection
              gameData={gameData}
              localization={localization}
              onCharacterSelect={handleSoloCharacterSelect}
            />
          </Suspense>
        </div>
      )}

      {currentView === 'builder' && selectedActor && (
        <Suspense fallback={<LoadingFallback />}>
          <CharacterBuilder
            key={selectedActor.ID}
            actor={selectedActor}
            gameData={gameData}
            localization={localization}
            initialSelections={characterSelections}
            onDraftChange={setCharacterSelections}
            onCharacterCreate={handleSoloCharacterCreate}
            onBack={() => {
              setSelectedActor(null);
              setCharacterSelections(null);
              setCurrentView('selection');
            }}
          />
        </Suspense>
      )}

      {currentView === 'sheet' && selectedActor && characterSelections && (
        <Suspense fallback={<LoadingFallback />}>
          <CharacterSheet
            actor={selectedActor}
            selections={characterSelections}
            gameData={gameData}
            localization={localization}
            onReset={handleSoloReset}
          />
        </Suspense>
      )}

      {currentView === 'ranking' && (
        <Suspense fallback={<LoadingFallback />}>
          <RankingPage
            user={currentUser}
            onBack={() => setCurrentView('menu')}
            onInspectPlayer={(targetId) => {
              setStatsReturnView('ranking');
              setStatsTargetUserId(targetId);
              setCurrentView('stats');
            }}
            localization={localization}
          />
        </Suspense>
      )}

      {(currentView === 'stats' || currentView === 'profile') && currentUser && (
        <Suspense fallback={<LoadingFallback />}>
          <StatsPage
            user={currentUser}
            initialTargetUserId={currentView === 'profile' ? currentUser.id : statsTargetUserId}
            backLabel={statsReturnView === 'ranking' ? '← Voltar ao Ranking' : '← Voltar ao Menu'}
            onProfileUpdated={handleProfileUpdated}
            onBack={() => {
              const dest = statsReturnView;
              setStatsTargetUserId(null);
              setStatsReturnView('menu');
              setCurrentView(dest);
            }}
          />
        </Suspense>
      )}

      {currentView === 'admin' && (
        <Suspense fallback={<LoadingFallback message="Carregando painel de administração..." />}>
          <AdminPage
            user={currentUser}
            gameData={gameData}
            localization={localization}
            onBack={() => {
              window.history.replaceState({ kodView: 'menu' }, '', '/');
              setCurrentView('menu');
            }}
          />
        </Suspense>
      )}

      {currentView === 'admin-tests' && currentUser && (
        <Suspense fallback={<LoadingFallback message="Carregando laboratório de testes..." />}>
          <TestRunnerPage
            user={currentUser}
            gameData={gameData}
            localization={localization}
            onBack={() => {
              window.history.replaceState({ kodView: 'menu' }, '', '/');
              setCurrentView('menu');
            }}
          />
        </Suspense>
      )}

      {currentView === 'map-editor' && (
        <Suspense fallback={<LoadingFallback message="Carregando editor de mapa..." />}>
          <MapEditorPage
            onBack={() => {
              window.history.replaceState({ kodView: 'menu' }, '', '/');
              setCurrentView('menu');
            }}
          />
        </Suspense>
      )}
    </main>
  );
}

export default App;
