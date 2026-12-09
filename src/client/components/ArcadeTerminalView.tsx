import React, { useEffect, useRef, useState } from 'react';
import {
  Blocks,
  ExternalLink,
  Gamepad2,
  Monitor,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { apiFetch } from '../api';
import type { ArcadePlayApp } from '../../shared/types';

/* ============================================================================
 * WEB AUDIO ARCADE SYNTHESIZER (ZERO EXTERNAL ASSETS)
 * ========================================================================== */
function playSynthTone(freq: number, endFreq: number, duration = 0.14, type: OscillatorType = 'triangle', muted = false) {
  if (muted) return;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), ctx.currentTime + duration);
    gain.gain.setValueAtTime(0.11, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + duration);
    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, duration * 1000 + 80);
  } catch {
    // Web Audio not available or blocked before gesture
  }
}

/* ============================================================================
 * GAME 1: PORTAL CHAMBER HOPPER (PORTAL 1 & 2 INSPIRED PHYSICS PLATFORMER)
 * ========================================================================== */
interface PortalChamberDef {
  title: string;
  hint: string;
  spawn: { x: number; y: number };
  exit: { x: number; y: number };
  platforms: Array<{ x: number; y: number; w: number; h: number; portalable?: boolean }>;
  cores: Array<{ x: number; y: number }>;
  defaultBlue: { x: number; y: number };
  defaultOrange: { x: number; y: number };
}

const PORTAL_CHAMBERS: PortalChamberDef[] = [
  {
    title: 'Chamber 01 · Momentum Intro',
    hint: 'Walk into the Blue Portal to warp up to the Orange Portal, grab all 3 Kindness Cores, and reach the Exit!',
    spawn: { x: 70, y: 260 },
    exit: { x: 560, y: 92 },
    platforms: [
      { x: 0, y: 310, w: 640, h: 50, portalable: true },
      { x: 350, y: 140, w: 260, h: 18, portalable: true },
      { x: 110, y: 220, w: 150, h: 16, portalable: true },
    ],
    cores: [
      { x: 185, y: 185 },
      { x: 420, y: 105 },
      { x: 495, y: 105 },
    ],
    defaultBlue: { x: 240, y: 280 },
    defaultOrange: { x: 380, y: 112 },
  },
  {
    title: 'Chamber 02 · Sky Bridge Leap',
    hint: 'Click anywhere in the chamber to aim your Blue Portal (Left Click) or Orange Portal (Shift+Click / Mode toggle)!',
    spawn: { x: 64, y: 260 },
    exit: { x: 556, y: 78 },
    platforms: [
      { x: 0, y: 310, w: 220, h: 50, portalable: true },
      { x: 420, y: 310, w: 220, h: 50, portalable: true },
      { x: 220, y: 220, w: 190, h: 16, portalable: true },
      { x: 440, y: 126, w: 180, h: 16, portalable: true },
      { x: 60, y: 138, w: 140, h: 16, portalable: true },
    ],
    cores: [
      { x: 125, y: 102 },
      { x: 315, y: 185 },
      { x: 505, y: 274 },
    ],
    defaultBlue: { x: 175, y: 280 },
    defaultOrange: { x: 120, y: 108 },
  },
  {
    title: 'Chamber 03 · Aperture Sky Vault',
    hint: 'Combine jumps and custom Blue/Orange portal placement to collect every floating energy core!',
    spawn: { x: 60, y: 260 },
    exit: { x: 318, y: 64 },
    platforms: [
      { x: 0, y: 310, w: 640, h: 50, portalable: true },
      { x: 40, y: 195, w: 130, h: 16, portalable: true },
      { x: 470, y: 195, w: 130, h: 16, portalable: true },
      { x: 240, y: 112, w: 160, h: 16, portalable: true },
    ],
    cores: [
      { x: 102, y: 158 },
      { x: 535, y: 158 },
      { x: 318, y: 268 },
      { x: 276, y: 76 },
    ],
    defaultBlue: { x: 140, y: 280 },
    defaultOrange: { x: 530, y: 164 },
  },
];

export const PortalChamberHopperGame: React.FC<{
  muted: boolean;
  onSaveScore: (score: number) => void;
}> = ({ muted, onSaveScore }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [chamberIdx, setChamberIdx] = useState(0);
  const [portalColor, setPortalColor] = useState<'blue' | 'orange'>('blue');
  const [score, setScore] = useState(0);
  const [phase, setPhase] = useState<'playing' | 'won'>('playing');
  const keysRef = useRef<{ left: boolean; right: boolean; jump: boolean }>({ left: false, right: false, jump: false });

  const stateRef = useRef({
    x: 70,
    y: 260,
    vx: 0,
    vy: 0,
    onGround: false,
    warpCooldown: 0,
    blue: { x: 240, y: 280 },
    orange: { x: 380, y: 112 },
    collected: new Set<number>(),
    particles: [] as Array<{ x: number; y: number; vx: number; vy: number; color: string; life: number }>,
    score: 0,
    chamberIdx: 0,
    won: false,
  });

  const loadChamber = (idx: number, resetScore = false) => {
    const ch = PORTAL_CHAMBERS[idx];
    const st = stateRef.current;
    st.chamberIdx = idx;
    st.x = ch.spawn.x;
    st.y = ch.spawn.y;
    st.vx = 0;
    st.vy = 0;
    st.warpCooldown = 20;
    st.blue = { ...ch.defaultBlue };
    st.orange = { ...ch.defaultOrange };
    st.collected = new Set();
    st.particles = [];
    if (resetScore) {
      st.score = 0;
      setScore(0);
    }
    st.won = false;
    setChamberIdx(idx);
    setPhase('playing');
  };

  useEffect(() => {
    loadChamber(0, true);
  }, []);

  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) return;
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keysRef.current.left = true;
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keysRef.current.right = true;
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W' || e.key === ' ') {
        e.preventDefault();
        keysRef.current.jump = true;
      }
      if (e.key === 'q' || e.key === 'Q') setPortalColor('blue');
      if (e.key === 'e' || e.key === 'E') setPortalColor('orange');
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keysRef.current.left = false;
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keysRef.current.right = false;
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W' || e.key === ' ') keysRef.current.jump = false;
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, []);

  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      const st = stateRef.current;
      const ch = PORTAL_CHAMBERS[st.chamberIdx];

      if (!st.won) {
        // Horizontal movement
        if (keysRef.current.left) st.vx = Math.max(-4.4, st.vx - 0.65);
        else if (keysRef.current.right) st.vx = Math.min(4.4, st.vx + 0.65);
        else st.vx *= 0.78;

        // Jump
        if (keysRef.current.jump && st.onGround) {
          st.vy = -10.2;
          st.onGround = false;
          playSynthTone(320, 560, 0.1, 'triangle', muted);
        }

        // Gravity & integration
        st.vy = Math.min(11, st.vy + 0.48);
        st.x += st.vx;
        st.y += st.vy;

        // Walls & pit reset
        st.x = Math.max(16, Math.min(624, st.x));
        if (st.y > 385) {
          st.x = ch.spawn.x;
          st.y = ch.spawn.y;
          st.vx = 0;
          st.vy = 0;
        }

        // Platform collisions
        st.onGround = false;
        for (const p of ch.platforms) {
          if (st.x + 12 > p.x && st.x - 12 < p.x + p.w) {
            if (st.vy >= 0 && st.y + 16 >= p.y && st.y + 16 - st.vy <= p.y + 12) {
              st.y = p.y - 16;
              st.vy = 0;
              st.onGround = true;
            }
          }
        }

        // Portal Teleportation (with momentum kick!)
        if (st.warpCooldown > 0) st.warpCooldown--;
        if (st.warpCooldown === 0) {
          const distBlue = Math.hypot(st.x - st.blue.x, st.y - st.blue.y);
          const distOrange = Math.hypot(st.x - st.orange.x, st.y - st.orange.y);
          if (distBlue < 22) {
            st.x = st.orange.x;
            st.y = st.orange.y - 6;
            st.vy = Math.min(-4.2, -Math.abs(st.vy) * 0.65 - 2.5);
            st.warpCooldown = 28;
            playSynthTone(280, 740, 0.16, 'sine', muted);
            for (let i = 0; i < 12; i++) {
              const a = (i / 12) * Math.PI * 2;
              st.particles.push({ x: st.orange.x, y: st.orange.y, vx: Math.cos(a) * 3.2, vy: Math.sin(a) * 3.2, color: '#F97316', life: 22 });
            }
          } else if (distOrange < 22) {
            st.x = st.blue.x;
            st.y = st.blue.y - 6;
            st.vy = Math.min(-4.2, -Math.abs(st.vy) * 0.65 - 2.5);
            st.warpCooldown = 28;
            playSynthTone(740, 280, 0.16, 'sine', muted);
            for (let i = 0; i < 12; i++) {
              const a = (i / 12) * Math.PI * 2;
              st.particles.push({ x: st.blue.x, y: st.blue.y, vx: Math.cos(a) * 3.2, vy: Math.sin(a) * 3.2, color: '#0EA5E9', life: 22 });
            }
          }
        }

        // Collect Kindness Cores
        ch.cores.forEach((core, idx) => {
          if (!st.collected.has(idx) && Math.hypot(st.x - core.x, st.y - core.y) < 22) {
            st.collected.add(idx);
            st.score += 120;
            setScore(st.score);
            playSynthTone(520, 920, 0.12, 'triangle', muted);
            for (let i = 0; i < 10; i++) {
              const a = (i / 10) * Math.PI * 2;
              st.particles.push({ x: core.x, y: core.y, vx: Math.cos(a) * 2.5, vy: Math.sin(a) * 2.5, color: '#FACC15', life: 20 });
            }
          }
        });

        // Exit Door check
        if (st.collected.size === ch.cores.length && Math.hypot(st.x - ch.exit.x, st.y - ch.exit.y) < 28) {
          st.score += 250;
          setScore(st.score);
          playSynthTone(440, 1080, 0.25, 'sine', muted);
          if (st.chamberIdx + 1 < PORTAL_CHAMBERS.length) {
            loadChamber(st.chamberIdx + 1, false);
          } else {
            st.won = true;
            setPhase('won');
            onSaveScore(st.score);
          }
        }
      }

      // Render Aperture Test Chamber
      if (ctx) {
        const bg = ctx.createLinearGradient(0, 0, 0, 360);
        bg.addColorStop(0, '#0B132B');
        bg.addColorStop(1, '#1C2541');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, 640, 360);

        // Aperture Grid Panels
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
        ctx.lineWidth = 1;
        for (let gx = 0; gx < 640; gx += 40) {
          ctx.beginPath();
          ctx.moveTo(gx, 0);
          ctx.lineTo(gx, 360);
          ctx.stroke();
        }
        for (let gy = 0; gy < 360; gy += 40) {
          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.lineTo(640, gy);
          ctx.stroke();
        }

        // Platforms
        for (const p of ch.platforms) {
          ctx.fillStyle = '#E2E8F0';
          ctx.fillRect(p.x, p.y, p.w, p.h);
          ctx.fillStyle = '#38BDF8';
          ctx.fillRect(p.x, p.y, p.w, 3);
        }

        // Exit Door
        const unlocked = st.collected.size === ch.cores.length;
        ctx.fillStyle = unlocked ? '#10B981' : '#475569';
        ctx.fillRect(ch.exit.x - 18, ch.exit.y - 26, 36, 48);
        ctx.strokeStyle = unlocked ? '#6EE7B7' : '#94A3B8';
        ctx.lineWidth = 3;
        ctx.strokeRect(ch.exit.x - 18, ch.exit.y - 26, 36, 48);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = '700 10px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(unlocked ? 'EXIT' : 'LOCK', ch.exit.x, ch.exit.y + 4);

        // Portals (Blue & Orange glowing ovals)
        for (const [pos, col, inner] of [
          [st.blue, '#0EA5E9', '#BAE6FD'],
          [st.orange, '#F97316', '#FED7AA'],
        ] as const) {
          ctx.save();
          ctx.translate(pos.x, pos.y);
          ctx.beginPath();
          ctx.ellipse(0, 0, 14, 24, 0, 0, Math.PI * 2);
          ctx.fillStyle = inner;
          ctx.fill();
          ctx.lineWidth = 4;
          ctx.strokeStyle = col;
          ctx.stroke();
          ctx.restore();
        }

        // Kindness Cores
        ch.cores.forEach((core, idx) => {
          if (st.collected.has(idx)) return;
          ctx.beginPath();
          ctx.arc(core.x, core.y, 9, 0, Math.PI * 2);
          ctx.fillStyle = '#FACC15';
          ctx.fill();
          ctx.lineWidth = 2.5;
          ctx.strokeStyle = '#FFFFFF';
          ctx.stroke();
        });

        // Player Runner Avatar
        ctx.fillStyle = '#38BDF8';
        ctx.fillRect(st.x - 10, st.y - 14, 20, 28);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(st.x - 6, st.y - 10, 12, 8);
        ctx.fillStyle = '#F97316';
        ctx.fillRect(st.x + (st.vx >= 0 ? 4 : -10), st.y + 2, 8, 4);

        // Particles
        st.particles = st.particles.filter((pt) => pt.life > 0);
        for (const pt of st.particles) {
          pt.x += pt.vx;
          pt.y += pt.vy;
          pt.life--;
          ctx.fillStyle = pt.color;
          ctx.globalAlpha = Math.max(0, pt.life / 24);
          ctx.fillRect(pt.x - 2, pt.y - 2, 4, 4);
        }
        ctx.globalAlpha = 1;
      }

      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [muted]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 640;
    const y = ((e.clientY - rect.top) / rect.height) * 360;
    const targetColor = e.shiftKey ? 'orange' : portalColor;
    if (targetColor === 'blue') {
      stateRef.current.blue = { x, y };
      playSynthTone(420, 680, 0.09, 'sine', muted);
    } else {
      stateRef.current.orange = { x, y };
      playSynthTone(360, 540, 0.09, 'sine', muted);
    }
  };

  const ch = PORTAL_CHAMBERS[chamberIdx];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div>
          <div className="font-mono font-bold text-sky-400">{ch.title}</div>
          <div className="text-slate-300">{ch.hint}</div>
        </div>
        <div className="flex items-center gap-2 font-mono">
          <span className="px-2.5 py-1 rounded bg-slate-800 text-amber-300 font-bold">SCORE {score}</span>
          <button
            type="button"
            onClick={() => loadChamber(0, true)}
            className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center gap-1"
          >
            <RotateCcw className="w-3 h-3" /> Reset
          </button>
        </div>
      </div>

      <div className="relative rounded-xl overflow-hidden border border-slate-700">
        <canvas
          ref={canvasRef}
          width={640}
          height={360}
          onClick={handleCanvasClick}
          className="w-full h-auto block cursor-crosshair bg-slate-950"
        />
        {phase === 'won' && (
          <div className="absolute inset-0 bg-slate-950/85 flex flex-col items-center justify-center p-6 text-center space-y-3">
            <div className="text-xs font-mono text-emerald-400">ALL 3 PORTAL CHAMBERS CLEARED</div>
            <div className="font-display text-2xl font-extrabold text-white">Portal Master · {score} pts!</div>
            <button
              type="button"
              onClick={() => loadChamber(0, true)}
              className="px-5 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-sm font-bold"
            >
              Play Again
            </button>
          </div>
        )}
      </div>

      {/* Tactile On-Screen Arcade Controls (Keyboard + Touch/Click Friendly!) */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onPointerDown={() => (keysRef.current.left = true)}
            onPointerUp={() => (keysRef.current.left = false)}
            onPointerLeave={() => (keysRef.current.left = false)}
            className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold min-h-[38px]"
          >
            ← Left
          </button>
          <button
            type="button"
            onPointerDown={() => (keysRef.current.jump = true)}
            onPointerUp={() => (keysRef.current.jump = false)}
            onPointerLeave={() => (keysRef.current.jump = false)}
            className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold min-h-[38px]"
          >
            ↑ Jump
          </button>
          <button
            type="button"
            onPointerDown={() => (keysRef.current.right = true)}
            onPointerUp={() => (keysRef.current.right = false)}
            onPointerLeave={() => (keysRef.current.right = false)}
            className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold min-h-[38px]"
          >
            Right →
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setPortalColor('blue')}
            className={`px-3 py-2 rounded-lg text-xs font-bold min-h-[38px] ${
              portalColor === 'blue' ? 'bg-sky-500 text-white ring-2 ring-white' : 'bg-slate-800 text-sky-300'
            }`}
          >
            Aim Blue Portal (Q)
          </button>
          <button
            type="button"
            onClick={() => setPortalColor('orange')}
            className={`px-3 py-2 rounded-lg text-xs font-bold min-h-[38px] ${
              portalColor === 'orange' ? 'bg-orange-500 text-white ring-2 ring-white' : 'bg-slate-800 text-orange-300'
            }`}
          >
            Aim Orange Portal (E)
          </button>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * GAME 2: VOXEL FORT RUSH (MINECRAFT + FORTNITE BLOCK BUILDER & DEFENSE)
 * ========================================================================== */
type CellType = 'empty' | 'core' | 'wood' | 'stone' | 'turret';

export const VoxelFortRushGame: React.FC<{
  muted: boolean;
  onSaveScore: (score: number) => void;
}> = ({ muted, onSaveScore }) => {
  const ROWS = 6;
  const COLS = 9;
  const CORE_R = 2;
  const CORE_C = 4;

  const makeEmptyGrid = (): CellType[][] => {
    const g: CellType[][] = Array.from({ length: ROWS }, () => Array.from({ length: COLS }, () => 'empty'));
    g[CORE_R][CORE_C] = 'core';
    return g;
  };

  const [grid, setGrid] = useState<CellType[][]>(makeEmptyGrid);
  const [tool, setTool] = useState<'wood' | 'stone' | 'turret'>('wood');
  const [materials, setMaterials] = useState(14);
  const [wave, setWave] = useState(1);
  const [coreHp, setCoreHp] = useState(100);
  const [score, setScore] = useState(0);
  const [banner, setBanner] = useState('Click tiles around your Bestie Core to build Wood Walls, Stone Forts & Crystal Turrets, then launch Wave 1!');
  const [finished, setFinished] = useState(false);

  const COSTS: Record<'wood' | 'stone' | 'turret', number> = { wood: 1, stone: 2, turret: 3 };

  const placeBlock = (r: number, c: number) => {
    if (finished) return;
    if (grid[r][c] === 'core') return;
    const cost = COSTS[tool];
    if (grid[r][c] === tool) return;
    if (materials < cost) {
      setBanner('Harvest more blocks or launch the next wave to earn materials!');
      return;
    }
    const next = grid.map((row) => [...row]);
    next[r][c] = tool;
    setGrid(next);
    setMaterials((m) => m - cost);
    setScore((s) => s + cost * 25);
    playSynthTone(tool === 'turret' ? 620 : tool === 'stone' ? 240 : 340, 480, 0.08, 'square', muted);
  };

  const runWave = () => {
    if (finished) return;
    let defensePower = 0;
    let turretCount = 0;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (grid[r][c] === 'wood') defensePower += 2;
        if (grid[r][c] === 'stone') defensePower += 4;
        if (grid[r][c] === 'turret') {
          defensePower += 6;
          turretCount++;
        }
      }
    }
    const waveThreat = wave * 12;
    const blocked = Math.min(waveThreat, defensePower);
    const dmg = Math.max(0, Math.round((waveThreat - blocked) * 1.8));
    const nextHp = Math.max(0, coreHp - dmg);
    const earned = 160 + turretCount * 45 + (dmg === 0 ? 100 : 0);
    const nextScore = score + earned;

    setCoreHp(nextHp);
    setScore(nextScore);

    if (nextHp <= 0) {
      setFinished(true);
      setBanner(`Bestie Core shielded down on Wave ${wave}! Final Score: ${nextScore} pts.`);
      playSynthTone(240, 110, 0.25, 'sawtooth', muted);
      onSaveScore(nextScore);
      return;
    }

    if (wave >= 4) {
      setFinished(true);
      const victoryScore = nextScore + nextHp * 3;
      setScore(victoryScore);
      setBanner(`FORT VICTORY! All 4 waves repelled with ${nextHp}% Core Shield! Score: ${victoryScore} pts!`);
      playSynthTone(520, 1040, 0.28, 'triangle', muted);
      onSaveScore(victoryScore);
      return;
    }

    setWave((w) => w + 1);
    setMaterials((m) => m + 7);
    setBanner(
      dmg === 0
        ? `Wave ${wave} cleanly repelled with ZERO damage! +7 materials for Wave ${wave + 1}!`
        : `Wave ${wave} survived (-${dmg}% shield). Reinforce with Stone or Crystal Turrets (+7 materials)!`
    );
    playSynthTone(420, 760, 0.16, 'triangle', muted);
  };

  const resetFort = () => {
    setGrid(makeEmptyGrid());
    setMaterials(14);
    setWave(1);
    setCoreHp(100);
    setScore(0);
    setFinished(false);
    setBanner('Fresh voxel plot ready! Build around your Bestie Core and launch Wave 1.');
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2 font-mono">
          <span className="px-2.5 py-1 rounded bg-emerald-950 text-emerald-300 font-bold">WAVE {wave}/4</span>
          <span className="px-2.5 py-1 rounded bg-sky-950 text-sky-300 font-bold">SHIELD {coreHp}%</span>
          <span className="px-2.5 py-1 rounded bg-amber-950 text-amber-300 font-bold">BLOCKS {materials}</span>
          <span className="px-2.5 py-1 rounded bg-slate-800 text-white font-bold">SCORE {score}</span>
        </div>
        <button
          type="button"
          onClick={resetFort}
          className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center gap-1"
        >
          <RotateCcw className="w-3 h-3" /> Reset Fort
        </button>
      </div>

      <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-sky-200">{banner}</div>

      {/* Tactile 9x6 Voxel Grid */}
      <div className="grid grid-cols-9 gap-1.5 p-3 rounded-xl bg-slate-950 border border-slate-700">
        {grid.map((row, r) =>
          row.map((cell, c) => (
            <button
              key={`${r}-${c}`}
              type="button"
              onClick={() => placeBlock(r, c)}
              className={`aspect-square rounded-lg border text-[10px] font-bold flex items-center justify-center transition-transform active:scale-95 ${
                cell === 'core'
                  ? 'bg-gradient-to-br from-sky-500 to-blue-700 border-sky-300 text-white shadow-md'
                  : cell === 'wood'
                  ? 'bg-amber-700 border-amber-500 text-amber-100'
                  : cell === 'stone'
                  ? 'bg-slate-500 border-slate-300 text-white'
                  : cell === 'turret'
                  ? 'bg-violet-600 border-fuchsia-300 text-white shadow-sm'
                  : 'bg-emerald-950/50 border-emerald-900/70 hover:border-sky-400 text-emerald-700'
              }`}
            >
              {cell === 'core'
                ? 'CORE'
                : cell === 'wood'
                ? 'W'
                : cell === 'stone'
                ? 'S'
                : cell === 'turret'
                ? '⚡'
                : '+'}
            </button>
          ))
        )}
      </div>

      {/* Material Bar & Wave Launch */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['wood', 'Wood Wall (1)', 'bg-amber-700'],
              ['stone', 'Stone Fort (2)', 'bg-slate-600'],
              ['turret', 'Crystal Turret (3)', 'bg-violet-600'],
            ] as const
          ).map(([key, label, swatch]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTool(key)}
              className={`px-3 py-2 rounded-lg text-xs font-bold text-white inline-flex items-center gap-1.5 min-h-[38px] ${swatch} ${
                tool === key ? 'ring-2 ring-white' : 'opacity-75 hover:opacity-100'
              }`}
            >
              <Blocks className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <button
          type="button"
          disabled={finished}
          onClick={runWave}
          className="px-4 py-2 rounded-lg bg-gradient-to-r from-emerald-500 to-sky-500 hover:from-emerald-600 hover:to-sky-600 text-white text-xs font-extrabold inline-flex items-center gap-1.5 min-h-[38px] disabled:opacity-50"
        >
          <Zap className="w-4 h-4" />
          <span>Launch Wave {wave}</span>
        </button>
      </div>
    </div>
  );
};

/* ============================================================================
 * SCHOOL-APPROVED GOOGLE PLAY & VIRTUAL TERMINAL CARTRIDGE HUB
 * ========================================================================== */
export const GooglePlayArcadeHub: React.FC<{
  onBootCartridge: (gameKey: ArcadePlayApp['terminalGameKey']) => void;
}> = ({ onBootCartridge }) => {
  const [apps, setApps] = useState<ArcadePlayApp[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [title, setTitle] = useState('');
  const [developer, setDeveloper] = useState('');
  const [category, setCategory] = useState('STEM & Voxel Building');
  const [playUrl, setPlayUrl] = useState('https://play.google.com/store/apps/details?id=');
  const [terminalGameKey, setTerminalGameKey] = useState<ArcadePlayApp['terminalGameKey']>('portal-hopper');
  const [description, setDescription] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadCatalog = () => {
    apiFetch<{ apps: ArcadePlayApp[]; canManage: boolean }>('/api/arcade/play-catalog')
      .then((res) => {
        setApps(res.apps);
        setCanManage(Boolean(res.canManage));
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadCatalog();
  }, []);

  const handleAddApp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    try {
      await apiFetch('/api/arcade/play-catalog', {
        method: 'POST',
        body: JSON.stringify({
          title,
          developer,
          category,
          playUrl,
          terminalGameKey,
          description,
        }),
      });
      setTitle('');
      setDeveloper('');
      setDescription('');
      setPlayUrl('https://play.google.com/store/apps/details?id=');
      setShowAddForm(false);
      setMsg('School-approved Google Play app added to your Arcade Terminal catalog!');
      loadCatalog();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Unable to add Play Store app.');
    }
  };

  const removeApp = async (id: string) => {
    try {
      await apiFetch(`/api/arcade/play-catalog/${id}`, { method: 'DELETE' });
      loadCatalog();
    } catch {
      // handled
    }
  };

  return (
    <div className="bg-white dark:bg-[#0B1E47] rounded-3xl border border-slate-200 dark:border-sky-400/25 p-5 sm:p-6 space-y-4 shadow-lg">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300">
            <ShieldCheck className="w-4 h-4" />
            <span>School-Approved Google Play Hub · Zero Ads, Zero Gambling, Verified Store Links</span>
          </div>
          <h2 className="font-display text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white mt-0.5">
            Google Play Educational Apps & Instant Terminal Cartridges
          </h2>
          <p className="text-xs text-slate-500 dark:text-blue-200/80 mt-0.5">
            Play our built-in HTML5 cartridges immediately inside the Virtual Arcade Terminal above, or open teacher-approved Android & Chromebook apps directly on Google Play.
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => setShowAddForm((s) => !s)}
            className="px-3.5 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-bold inline-flex items-center gap-1.5 min-h-[40px] shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{showAddForm ? 'Close Form' : 'Approve Google Play App'}</span>
          </button>
        )}
      </div>

      {msg && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-700 text-xs text-emerald-800 dark:text-emerald-200">
          {msg}
        </div>
      )}
      {err && (
        <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-700 text-xs text-red-800 dark:text-red-200">
          {err}
        </div>
      )}

      {showAddForm && canManage && (
        <form
          onSubmit={handleAddApp}
          className="p-4 rounded-2xl bg-slate-50 dark:bg-[#081738] border border-slate-200 dark:border-sky-400/20 grid grid-cols-1 sm:grid-cols-2 gap-3"
        >
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="App Title (e.g., GeoGebra 3D)"
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs min-h-[38px]"
          />
          <input
            type="text"
            value={developer}
            onChange={(e) => setDeveloper(e.target.value)}
            placeholder="Developer (e.g., GeoGebra)"
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs min-h-[38px]"
          />
          <input
            type="url"
            required
            value={playUrl}
            onChange={(e) => setPlayUrl(e.target.value)}
            placeholder="https://play.google.com/store/apps/details?id=..."
            className="sm:col-span-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs min-h-[38px]"
          />
          <input
            type="text"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            placeholder="Category (e.g., STEM & Math)"
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs min-h-[38px]"
          />
          <select
            value={terminalGameKey}
            onChange={(e) => setTerminalGameKey(e.target.value as ArcadePlayApp['terminalGameKey'])}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs min-h-[38px]"
          >
            <option value="portal-hopper">Paired Cartridge: Portal Chamber Hopper</option>
            <option value="voxel-fort">Paired Cartridge: Voxel Fort Rush</option>
            <option value="kart-dash">Paired Cartridge: Turbo Kart Quest</option>
            <option value="logic-circuit">Paired Cartridge: Solar Circuit Grid</option>
            <option value="rocket-coop">Paired Cartridge: Mind Rocket</option>
            <option value="pattern-pulse">Paired Cartridge: Pattern Pulse</option>
          </select>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Short educational summary"
            className="sm:col-span-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs min-h-[38px]"
          />
          <div className="sm:col-span-2 flex justify-end">
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold min-h-[38px]"
            >
              Save to School Arcade Catalog
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
        {apps.map((app) => (
          <div
            key={app.id}
            className="rounded-2xl border border-slate-200 dark:border-sky-400/20 bg-slate-50/70 dark:bg-[#081738] p-4 flex flex-col justify-between gap-3"
          >
            <div className="space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className="w-3 h-8 rounded-sm shrink-0"
                    style={{ backgroundColor: app.accentColor }}
                  />
                  <div>
                    <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white leading-tight">
                      {app.title}
                    </h3>
                    <div className="text-[11px] text-slate-500 dark:text-blue-200/75">
                      {app.developer} · {app.ageRating}
                    </div>
                  </div>
                </div>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => removeApp(app.id)}
                    aria-label={`Remove ${app.title}`}
                    className="p-1 text-slate-400 hover:text-red-500"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <div className="text-[11px] font-mono font-semibold text-[#1D4ED8] dark:text-sky-300">
                {app.category}
              </div>
              <p className="text-xs text-slate-600 dark:text-blue-100/80 leading-relaxed">{app.description}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200/80 dark:border-sky-400/15">
              <button
                type="button"
                onClick={() => onBootCartridge(app.terminalGameKey)}
                className="flex-1 px-3 py-2 rounded-xl bg-slate-900 dark:bg-sky-500 hover:bg-slate-800 dark:hover:bg-sky-400 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 min-h-[38px]"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Boot in Terminal</span>
              </button>
              <a
                href={app.playUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-2 rounded-xl border border-emerald-500/50 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200 text-xs font-bold inline-flex items-center gap-1 min-h-[38px] hover:border-emerald-500"
              >
                <span>Google Play</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

/* ============================================================================
 * VIRTUAL ARCADE CONSOLE TERMINAL BEZEL WRAPPER
 * ========================================================================== */
export const VirtualArcadeTerminalFrame: React.FC<{
  activeTitle: string;
  activeCartridgeKey: string;
  muted: boolean;
  onToggleMute: () => void;
  children: React.ReactNode;
}> = ({ activeTitle, activeCartridgeKey, muted, onToggleMute, children }) => {
  const [crtMode, setCrtMode] = useState(false);

  return (
    <div className="rounded-3xl bg-[#090F1E] border-2 border-slate-700 shadow-2xl overflow-hidden">
      {/* Arcade Console Top Bezel */}
      <div className="px-4 sm:px-5 py-3 bg-gradient-to-r from-[#0F172A] via-[#132347] to-[#0F172A] border-b border-slate-700/80 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-sky-500/20 border border-sky-400/40 flex items-center justify-center text-sky-300">
            <Gamepad2 className="w-4 h-4" />
          </div>
          <div>
            <div className="text-[10px] font-mono uppercase tracking-wider text-sky-400">
              BYB VIRTUAL ARCADE TERMINAL · CARTRIDGE [{activeCartridgeKey.toUpperCase()}]
            </div>
            <div className="font-display text-sm sm:text-base font-extrabold text-white leading-tight">
              {activeTitle}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setCrtMode((c) => !c)}
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-semibold border inline-flex items-center gap-1 ${
              crtMode
                ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                : 'bg-slate-800 border-slate-700 text-slate-300'
            }`}
          >
            <Monitor className="w-3.5 h-3.5" />
            <span>{crtMode ? 'CRT Retro' : 'OLED Crisp'}</span>
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            className="px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-semibold bg-slate-800 border border-slate-700 text-slate-200 inline-flex items-center gap-1"
          >
            {muted ? <VolumeX className="w-3.5 h-3.5 text-rose-400" /> : <Volume2 className="w-3.5 h-3.5 text-emerald-400" />}
            <span>{muted ? 'Muted' : 'Synth FX'}</span>
          </button>
        </div>
      </div>

      {/* Playable Terminal Screen */}
      <div className="relative p-4 sm:p-5 bg-[#0B1222] text-white">
        {children}
        {crtMode && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-20"
            style={{
              backgroundImage:
                'repeating-linear-gradient(0deg, rgba(0,0,0,0.45) 0px, rgba(0,0,0,0.45) 1px, transparent 1px, transparent 3px)',
            }}
          />
        )}
      </div>

      {/* Console Footer Strip */}
      <div className="px-4 sm:px-5 py-2.5 bg-[#070B15] border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
        <span className="inline-flex items-center gap-1.5 text-sky-300">
          <Sparkles className="w-3.5 h-3.5" /> +3 Creative World Credits awarded on every completed round
        </span>
        <span>Zero Loot Boxes · Zero Ads · Playable Keyboard + Touch</span>
      </div>
    </div>
  );
};
