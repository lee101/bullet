
import React, { useState, useEffect, useMemo, useCallback, useRef, Suspense, lazy } from 'react';
import { GameCanvas } from './components/GameCanvas';
import { HUD } from './components/HUD';
import { MainMenu } from './components/MainMenu';
import { GameEngine } from './engine/GameEngine';
import { InputManager } from './engine/InputManager';
import { audioManager } from './engine/AudioManager';
import { shouldRunTests } from './engine/TestRunner';
import { assetManager, LoadProgress } from './engine/AssetManager';
import { GameState, LobbySlot, InputType } from './types';

// Lazy load non-critical components
const UpgradeScreen = lazy(() => import('./components/UpgradeScreen').then(m => ({ default: m.UpgradeScreen })));
const ShopUI = lazy(() => import('./components/ShopUI').then(m => ({ default: m.ShopUI })));
const TestUI = lazy(() => import('./components/TestUI').then(m => ({ default: m.TestUI })));
const Lobby = lazy(() => import('./components/Lobby').then(m => ({ default: m.Lobby })));
const CharacterSelect = lazy(() => import('./components/CharacterSelect').then(m => ({ default: m.CharacterSelect })));
const StatsOverlay = lazy(() => import('./components/StatsOverlay').then(m => ({ default: m.StatsOverlay })));

// Suspense fallback component
const LoadingFallback: React.FC = () => (
  <div className="flex items-center justify-center h-screen bg-black/60 backdrop-blur-xl">
    <div className="text-white text-2xl font-orbitron">Loading...</div>
  </div>
);

const createEmptySlot = (): LobbySlot => ({
  joined: false,
  controllerId: null,
  inputType: 'GAMEPAD',
  selectedCharacter: null,
  ready: false,
});

const App: React.FC = () => {
  const input = useMemo(() => new InputManager(), []);
  const engine = useMemo(() => new GameEngine(input), [input]);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('perf') === '1' || params.get('test') === 'true') {
      (window as unknown as { __ENGINE__?: GameEngine }).__ENGINE__ = engine;
    }
  }, [engine]);

  // Expose test helpers for automated testing (when perf=1 or test=true)
  const testHelpersRef = useRef<{ startWithSelections?: (chars: string[]) => void }>({});
  testHelpersRef.current.startWithSelections = (characterIds: string[]) => {
    const selections = characterIds.map((charId, i) => ({
      slotIndex: i,
      characterId: charId,
      controllerId: i >= 2 ? i : (i === 0 ? -1 : -2),
      inputType: (i === 0 ? 'KEYBOARD_WASD' : i === 1 ? 'KEYBOARD_ARROWS' : 'GAMEPAD') as InputType,
    }));
    handleStartGame(selections);
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('perf') === '1' || params.get('test') === 'true') {
      (window as unknown as { __TEST_HELPERS__?: typeof testHelpersRef.current }).__TEST_HELPERS__ = testHelpersRef.current;
    }
  }, []);

  const [gameState, setGameState] = useState<GameState>(GameState.MENU);
  const [drawState, setDrawState] = useState(engine.getDrawState());
  const [lobbySlots, setLobbySlots] = useState<LobbySlot[]>([createEmptySlot(), createEmptySlot(), createEmptySlot(), createEmptySlot()]);
  const [fps, setFps] = useState(60);
  const [preWarmed, setPreWarmed] = useState(false);
  const [loadProgress, setLoadProgress] = useState<LoadProgress>({ loaded: 0, total: 0, phase: 'critical', percent: 0 });
  const [showStats, setShowStats] = useState(false);
  const frameTimesRef = useRef<number[]>([]);
  const lastFrameRef = useRef(performance.now());

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const quality = params.get('quality');
    const isPerf = params.get('perf') === '1' || params.get('test') === 'true';
    if (quality === 'low' || params.get('lowres') === '1') assetManager.setQuality('low');
    else if (quality === 'full') assetManager.setQuality('full');
    else if (isPerf) assetManager.setQuality('full');
    else assetManager.setQuality('auto');
  }, []);

  // Pre-warm engine with progress tracking
  useEffect(() => {
    if (!preWarmed && gameState === GameState.MENU) {
      assetManager.setProgressCallback(setLoadProgress);
      engine.preWarm().then(() => setPreWarmed(true));
    }
  }, [engine, gameState, preWarmed]);

  useEffect(() => {
    const interval = setInterval(() => {
      const now = performance.now();
      const delta = now - lastFrameRef.current;
      lastFrameRef.current = now;

      // Track frame times for FPS calculation
      frameTimesRef.current.push(delta);
      if (frameTimesRef.current.length > 30) frameTimesRef.current.shift();
      const avgFrame = frameTimesRef.current.reduce((a, b) => a + b, 0) / frameTimesRef.current.length;
      setFps(Math.round(1000 / avgFrame));

      const state = engine.getDrawState();
      setDrawState(state);
      setGameState(engine.state);

      // Handle music based on game state
      const hasBoss = state.enemies.some(e => e.type === 'BOSS_DRAKE');
      const bossCount = state.enemies.filter(e => e.type === 'BOSS_DRAKE').length;

      if (engine.state === GameState.MENU || engine.state === GameState.LOBBY || engine.state === GameState.CHARACTER_SELECT) {
        audioManager.play('menu');
        audioManager.clearEffects();
      } else if (engine.state === GameState.SHOP) {
        audioManager.play('town');
        audioManager.clearEffects();
      } else if (engine.state === GameState.PLAYING) {
        const inCombat = state.enemies.length > 2;
        audioManager.play(inCombat ? 'battle' : 'explore');
        if (hasBoss) {
          const bossIntensity = Math.min(1, bossCount * 0.5 + 0.5);
          audioManager.blendBossMusic(bossIntensity);
          audioManager.applyDangerEffect(bossIntensity * 0.3);
        } else {
          audioManager.blendBossMusic(0);
          if (!inCombat) audioManager.clearEffects();
        }
      } else if (engine.state === GameState.GAME_OVER) {
        audioManager.play('menu');
        audioManager.clearEffects();
      }
    }, 16);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (gameState === GameState.SHOP) {
          engine.exitShop();
        } else if (gameState === GameState.PLAYING) {
          engine.pause();
        } else if (gameState === GameState.PAUSED) {
          engine.resume();
        }
      }
      if (e.key === 'Tab' && (gameState === GameState.PLAYING || gameState === GameState.PAUSED)) {
        e.preventDefault();
        setShowStats(prev => !prev);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      clearInterval(interval);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [engine, gameState]);

  const handleStart = (_playerCount: number) => {
    setLobbySlots([createEmptySlot(), createEmptySlot(), createEmptySlot(), createEmptySlot()]);
    setGameState(GameState.LOBBY);
    engine.state = GameState.LOBBY;
  };

  const handlePlayerJoin = useCallback((slot: number, controllerId: number, inputType: InputType) => {
    setLobbySlots(prev => {
      const next = [...prev];
      next[slot] = { joined: true, controllerId, inputType, selectedCharacter: null, ready: false };
      return next;
    });
  }, []);

  const handlePlayerLeave = useCallback((slot: number) => {
    setLobbySlots(prev => {
      const next = [...prev];
      next[slot] = createEmptySlot();
      return next;
    });
  }, []);

  const handleLobbyProceed = useCallback(() => {
    setGameState(GameState.CHARACTER_SELECT);
    engine.state = GameState.CHARACTER_SELECT;
  }, [engine]);

  const handleLobbyBack = useCallback(() => {
    setGameState(GameState.MENU);
    engine.state = GameState.MENU;
  }, [engine]);

  const handleSelectCharacter = useCallback((slotIndex: number, characterId: string) => {
    setLobbySlots(prev => {
      const next = [...prev];
      if (next[slotIndex]) next[slotIndex] = { ...next[slotIndex], selectedCharacter: characterId };
      return next;
    });
  }, []);

  const handleReady = useCallback((slotIndex: number, ready: boolean) => {
    setLobbySlots(prev => {
      const next = [...prev];
      if (next[slotIndex]) next[slotIndex] = { ...next[slotIndex], ready };
      return next;
    });
  }, []);

  const handleCharacterSelectBack = useCallback(() => {
    setGameState(GameState.LOBBY);
    engine.state = GameState.LOBBY;
  }, [engine]);

  const handleStartGame = useCallback((selections: { slotIndex: number; characterId: string; controllerId: number; inputType: InputType }[]) => {
    engine.startWithCharacters(selections);
    setGameState(GameState.PLAYING);
  }, [engine]);

  const handleRestart = async () => {
    await engine.reset();
    setGameState(GameState.MENU);
  };

  const handleUpgrade = (id: string) => {
    engine.applyUpgrade(id);
  };

  const handleBuy = (pIdx: number, itemId: string, price: number) => {
    engine.buyItem(pIdx, itemId, price);
  };

  const handleExitShop = () => {
    engine.exitShop();
  };

  const handleEquipSpell = (pIdx: number, spellId: string, slotIdx: number) => {
    engine.equipSpell(pIdx, spellId, slotIdx);
  };

  const handleAllocateStat = (pIdx: number, stat: 'hp' | 'damage' | 'magic' | 'speed') => {
    engine.allocateStat(pIdx, stat);
  };

  const handleResume = () => {
    engine.resume();
  };

  const handleQuitToMenu = async () => {
    await engine.reset();
    setGameState(GameState.MENU);
  };

  if (shouldRunTests()) {
    return (
      <Suspense fallback={<LoadingFallback />}>
        <TestUI />
      </Suspense>
    );
  }

  return (
    <div className="relative w-screen h-screen bg-[#050505] overflow-hidden font-rajdhani text-white">
      <div className="w-full h-full">
        <div className="relative w-full h-full">

          {gameState === GameState.MENU && <MainMenu onStart={handleStart} loadProgress={loadProgress} />}

          {gameState === GameState.LOBBY && (
            <Suspense fallback={<LoadingFallback />}>
              <Lobby
                onPlayerJoin={handlePlayerJoin}
                onPlayerLeave={handlePlayerLeave}
                onProceed={handleLobbyProceed}
                onBack={handleLobbyBack}
              />
            </Suspense>
          )}

          {gameState === GameState.CHARACTER_SELECT && (
            <Suspense fallback={<LoadingFallback />}>
              <CharacterSelect
                slots={lobbySlots}
                onSelectCharacter={handleSelectCharacter}
                onReady={handleReady}
                onBack={handleCharacterSelectBack}
                onStartGame={handleStartGame}
              />
            </Suspense>
          )}

          {gameState === GameState.UPGRADE && (
            <Suspense fallback={<LoadingFallback />}>
              <UpgradeScreen onSelect={handleUpgrade} />
            </Suspense>
          )}

          {gameState === GameState.SHOP && (
            <Suspense fallback={<LoadingFallback />}>
              <ShopUI
                  players={drawState.players}
                  money={drawState.money}
                  town={drawState.town}
                  onBuy={handleBuy}
                  onEquipSpell={handleEquipSpell}
                  onAllocateStat={handleAllocateStat}
                  onExit={handleExitShop}
              />
            </Suspense>
          )}

          <div className="relative w-full h-full flex items-center justify-center">
            <GameCanvas engine={engine} />
            {gameState !== GameState.MENU && gameState !== GameState.LOBBY && gameState !== GameState.CHARACTER_SELECT && (
              <HUD
                players={drawState.players}
                score={drawState.score}
                money={drawState.money}
                town={drawState.town}
                traders={drawState.traders}
                playerPositions={drawState.playerPositions}
                onRestart={handleRestart}
                onPause={() => engine.pause()}
                fps={fps}
              />
            )}
          </div>

          {showStats && (gameState === GameState.PLAYING || gameState === GameState.PAUSED) && (
            <Suspense fallback={<LoadingFallback />}>
              <StatsOverlay
                players={drawState.players}
                score={drawState.score}
                money={drawState.money}
                fps={fps}
              />
            </Suspense>
          )}

          {gameState === GameState.PAUSED && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-md p-8">
              <div className="bg-black/90 border border-white/20 rounded-3xl shadow-[0_0_50px_rgba(255,255,255,0.1)] max-w-4xl w-full max-h-[90vh] overflow-auto">
                <div className="text-center p-6 border-b border-white/10">
                  <h2 className="text-4xl font-orbitron font-bold text-white mb-1">PAUSED</h2>
                  <p className="text-white/40 tracking-[0.3em] uppercase text-xs">Press ESC or Start to resume</p>
                </div>

                <div className="p-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
                    {drawState.players.map((p, idx) => (
                      <div key={idx} className="bg-white/5 border border-white/10 rounded-xl p-4">
                        <div className="flex items-center justify-between mb-3">
                          <span className="font-orbitron font-bold text-lg" style={{ color: p.color }}>Player {idx + 1}</span>
                          <span className="text-yellow-400 text-sm">Lv.{p.level}</span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-sm mb-3">
                          <div className="flex justify-between"><span className="text-white/50">HP</span><span className="text-green-400">{p.hp}/{p.maxHp}</span></div>
                          <div className="flex justify-between"><span className="text-white/50">MP</span><span className="text-purple-400">{p.magic}/{p.maxMagic}</span></div>
                          <div className="flex justify-between"><span className="text-white/50">DMG</span><span className="text-red-400">{p.damage}</span></div>
                          <div className="flex justify-between"><span className="text-white/50">SPD</span><span className="text-blue-400">{p.speed.toFixed(1)}</span></div>
                        </div>
                        <div className="border-t border-white/10 pt-2">
                          <div className="text-[10px] text-white/40 uppercase mb-1">Equipped Spells</div>
                          <div className="flex gap-1">
                            {p.equippedSpells.map((spellId, si) => (
                              <div key={si} className="w-8 h-8 bg-black/40 rounded border border-white/10 flex items-center justify-center text-sm">
                                {spellId ? '✨' : '—'}
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="flex justify-center gap-4">
                    <button
                      onClick={handleResume}
                      className="px-8 py-3 bg-green-600/80 border border-green-500/50 text-white rounded-full font-bold uppercase tracking-wider hover:bg-green-500 transition-colors"
                    >
                      Resume
                    </button>
                    <button
                      onClick={handleQuitToMenu}
                      className="px-8 py-3 bg-red-900/50 border border-red-500/30 text-red-400 rounded-full font-bold uppercase tracking-wider hover:bg-red-900/70 transition-colors"
                    >
                      Quit
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {gameState === GameState.GAME_OVER && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center bg-red-950/40 backdrop-blur-md">
              <div className="text-center p-12 bg-black border border-red-500 rounded-3xl shadow-[0_0_50px_rgba(239,68,68,0.2)] max-w-lg w-full">
                <h2 className="text-6xl font-orbitron font-bold text-red-500 mb-2 text-center">HERO FALLEN</h2>
                <p className="text-gray-400 mb-8 tracking-[0.2em] uppercase font-light text-center">The Ancient Citadel is Lost</p>
                <div className="text-4xl font-bold mb-10 text-white font-orbitron text-center">SCORE: {drawState.score.toLocaleString()}</div>
                <button
                  onClick={handleRestart}
                  className="px-10 py-4 bg-red-600 text-white rounded-full font-bold uppercase tracking-widest hover:bg-red-500 transition-colors shadow-xl w-full"
                >
                  Recall Souls
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="fixed inset-0 pointer-events-none opacity-20 z-[-1] overflow-hidden">
        <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] bg-blue-600 rounded-full blur-[150px]" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] bg-red-600 rounded-full blur-[150px]" />
      </div>
    </div>
  );
};

export default App;
