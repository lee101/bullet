import React from 'react';
import { PlayerStats } from '../types';
import { ALL_CHARACTERS } from '../constants';

interface StatsOverlayProps {
  players: PlayerStats[];
  score: number;
  money: number;
  waveNumber?: number;
  fps?: number;
}

export const StatsOverlay: React.FC<StatsOverlayProps> = ({ players, score, money, waveNumber, fps }) => {
  return (
    <div className="fixed inset-0 z-[80] bg-black/80 backdrop-blur-md flex items-center justify-center pointer-events-none">
      <div className="bg-black/60 border border-white/20 rounded-2xl p-6 max-w-4xl w-full mx-4">
        <div className="flex justify-between items-center mb-6 border-b border-white/10 pb-4">
          <h2 className="text-2xl font-orbitron font-bold text-white uppercase tracking-wider">Stats</h2>
          <div className="flex gap-6 text-sm">
            <span className="text-white/60">Score: <span className="text-yellow-400 font-bold">{score.toLocaleString()}</span></span>
            <span className="text-white/60">Gold: <span className="text-yellow-400 font-bold">{money.toLocaleString()}</span></span>
            {waveNumber !== undefined && <span className="text-white/60">Wave: <span className="text-cyan-400 font-bold">{waveNumber}</span></span>}
            {fps !== undefined && <span className="text-white/40">FPS: <span className={fps >= 50 ? 'text-green-400' : fps >= 30 ? 'text-yellow-400' : 'text-red-400'}>{fps}</span></span>}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {players.map((p, idx) => {
            const character = ALL_CHARACTERS.find(c => c.id === p.characterId);
            return (
              <div key={p.id} className="bg-white/5 border border-white/10 rounded-xl p-4">
                <div className="flex items-center gap-3 mb-3 border-b border-white/10 pb-3">
                  <div className="w-10 h-10 rounded-full flex items-center justify-center text-2xl" style={{ backgroundColor: p.color + '30', border: `2px solid ${p.color}` }}>
                    {character?.icon || 'P'}
                  </div>
                  <div>
                    <div className="font-orbitron font-bold text-white text-sm">Player {idx + 1}</div>
                    <div className="text-[10px] text-white/50 uppercase">{character?.name || 'Unknown'}</div>
                  </div>
                </div>

                <div className="space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-white/50">Level</span>
                    <span className="text-yellow-400 font-bold">{p.level}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-white/50">XP</span>
                    <span className="text-cyan-400 font-bold">{p.xp} / {p.xpToNext}</span>
                  </div>

                  <div className="border-t border-white/10 pt-2 mt-2">
                    <div className="flex justify-between">
                      <span className="text-red-400">HP</span>
                      <span className="text-white font-bold">{Math.floor(p.hp)} / {p.maxHp}</span>
                    </div>
                    <div className="h-1 bg-black/40 rounded-full mt-1">
                      <div className="h-full bg-red-500 rounded-full" style={{ width: `${(p.hp / p.maxHp) * 100}%` }} />
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between">
                      <span className="text-purple-400">Magic</span>
                      <span className="text-white font-bold">{Math.floor(p.magic)} / {p.maxMagic}</span>
                    </div>
                    <div className="h-1 bg-black/40 rounded-full mt-1">
                      <div className="h-full bg-purple-500 rounded-full" style={{ width: `${(p.magic / p.maxMagic) * 100}%` }} />
                    </div>
                  </div>

                  <div className="border-t border-white/10 pt-2 mt-2 grid grid-cols-2 gap-2">
                    <div className="flex justify-between">
                      <span className="text-white/50">DMG</span>
                      <span className="text-red-400 font-bold">{p.damage}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-white/50">SPD</span>
                      <span className="text-blue-400 font-bold">{p.speed.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-white/50">PROJ</span>
                      <span className="text-orange-400 font-bold">{p.projectileCount}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-white/50">CRIT</span>
                      <span className="text-yellow-400 font-bold">{((p.critChance || 0) * 100).toFixed(0)}%</span>
                    </div>
                  </div>

                  <div className="border-t border-white/10 pt-2 mt-2">
                    <div className="text-[9px] text-white/40 uppercase mb-1">Equipment</div>
                    <div className="flex gap-1 flex-wrap">
                      {p.weaponSlots.length > 0 ? (
                        p.weaponSlots.map((w, i) => <span key={i} className="px-1.5 py-0.5 bg-yellow-500/20 text-yellow-400 text-[8px] rounded">{w}</span>)
                      ) : <span className="text-white/30 text-[8px]">None</span>}
                    </div>
                    <div className="flex gap-1 flex-wrap mt-1">
                      {p.armorSlots.length > 0 ? (
                        p.armorSlots.map((a, i) => <span key={i} className="px-1.5 py-0.5 bg-blue-500/20 text-blue-400 text-[8px] rounded">{a}</span>)
                      ) : <span className="text-white/30 text-[8px]">None</span>}
                    </div>
                  </div>

                  {p.statPoints > 0 && (
                    <div className="border-t border-white/10 pt-2 mt-2">
                      <span className="text-green-400 font-bold">{p.statPoints} stat points available</span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-4 text-center text-white/30 text-xs">
          Press TAB to close
        </div>
      </div>
    </div>
  );
};
