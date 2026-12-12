/* ============================================================================
 * BULLY YOUR BESTIE — TACTILE INTERACTION & VISUAL FEEDBACK ENGINE
 * Lightweight procedural Web Audio chimes (opt-out) + GPU micro-celebrations
 * + zero-rerender CSS pointer-spotlight tracking.
 * ========================================================================== */

const SFX_STORAGE_KEY = 'byb_sfx_enabled';

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {
      // Autoplay blocked until first user gesture
    });
  }
  return audioCtx;
}

export function isSfxEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = localStorage.getItem(SFX_STORAGE_KEY);
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
}

export function setSfxEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(SFX_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage quota errors
  }
}

export function isReducedMotionPreferred(): boolean {
  if (typeof window === 'undefined') return true;
  if (document.documentElement.classList.contains('reduce-motion')) return true;
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export type UiToneKind = 'tap' | 'nav' | 'success' | 'portal' | 'emote';

export function playUiTone(kind: UiToneKind): void {
  if (!isSfxEnabled()) return;
  const ctx = getAudioContext();
  if (!ctx || ctx.state !== 'running') return;

  try {
    const now = ctx.currentTime;
    const playNote = (
      freqStart: number,
      freqEnd: number,
      startOffset: number,
      duration: number,
      gainPeak: number,
      type: OscillatorType = 'sine'
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, now + startOffset);
      if (freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(freqEnd, now + startOffset + duration);
      }
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.linearRampToValueAtTime(gainPeak, now + startOffset + Math.min(0.014, duration * 0.25));
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    if (kind === 'tap') {
      playNote(520, 620, 0, 0.055, 0.032, 'triangle');
    } else if (kind === 'nav') {
      playNote(440, 528, 0, 0.06, 0.024, 'sine');
    } else if (kind === 'success') {
      playNote(523.25, 523.25, 0, 0.11, 0.042, 'triangle');
      playNote(659.25, 659.25, 0.07, 0.12, 0.045, 'triangle');
      playNote(783.99, 1046.5, 0.14, 0.22, 0.048, 'sine');
    } else if (kind === 'portal') {
      playNote(280, 740, 0, 0.19, 0.04, 'sine');
      playNote(420, 1020, 0.05, 0.2, 0.03, 'triangle');
    } else if (kind === 'emote') {
      playNote(587.33, 880, 0, 0.14, 0.038, 'triangle');
    }
  } catch {
    // Non-fatal audio synthesis guard
  }
}

export type BurstTheme = 'gold' | 'emerald' | 'sky';

const BURST_PALETTES: Record<BurstTheme, string[]> = {
  gold: ['#FACC15', '#F59E0B', '#38BDF8', '#34D399', '#FFFFFF'],
  emerald: ['#10B981', '#34D399', '#38BDF8', '#A7F3D0', '#FDE047'],
  sky: ['#38BDF8', '#3B82F6', '#818CF8', '#F97316', '#FFFFFF'],
};

/**
 * Spawns a transient GPU-composited micro-celebration burst at the pointer or anchor element.
 * Skipped automatically when reduced-motion is enabled.
 */
export function triggerCelebrationBurst(
  origin?: { clientX?: number; clientY?: number } | HTMLElement | null,
  theme: BurstTheme = 'gold'
): void {
  if (typeof document === 'undefined' || isReducedMotionPreferred()) return;

  let x = window.innerWidth * 0.5;
  let y = window.innerHeight * 0.36;

  if (origin && 'getBoundingClientRect' in origin) {
    const rect = origin.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      x = rect.left + rect.width * 0.5;
      y = rect.top + rect.height * 0.5;
    }
  } else if (origin && typeof origin.clientX === 'number' && typeof origin.clientY === 'number' && (origin.clientX > 0 || origin.clientY > 0)) {
    x = origin.clientX;
    y = origin.clientY;
  }

  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.className = 'byb-burst-host';
  host.style.left = `${x}px`;
  host.style.top = `${y}px`;

  const colors = BURST_PALETTES[theme];

  const ring = document.createElement('span');
  ring.className = 'byb-burst-ring';
  ring.style.borderColor = colors[0];
  host.appendChild(ring);

  const count = 12;
  for (let i = 0; i < count; i++) {
    const dot = document.createElement('span');
    dot.className = 'byb-burst-dot';
    const angle = (i / count) * Math.PI * 2 + (i % 2 === 0 ? 0.14 : -0.14);
    const dist = 34 + (i % 3) * 18;
    const dx = Math.cos(angle) * dist;
    const dy = Math.sin(angle) * dist - 10;
    dot.style.setProperty('--dx', `${dx.toFixed(1)}px`);
    dot.style.setProperty('--dy', `${dy.toFixed(1)}px`);
    dot.style.backgroundColor = colors[i % colors.length];
    dot.style.width = i % 2 === 0 ? '7px' : '5px';
    dot.style.height = i % 2 === 0 ? '7px' : '5px';
    host.appendChild(dot);
  }

  document.body.appendChild(host);
  window.setTimeout(() => {
    host.remove();
  }, 680);
}

const lastMoteSpawnAt = new WeakMap<HTMLElement, number>();
const SHEEN_MOTE_COLORS = ['#E0E7FF', '#C4B5FD', '#7DD3FC', '#FDE68A', '#A5B4FC'];

function spawnHoverSheenMote(el: HTMLElement, relX: number, relY: number): void {
  if (typeof document === 'undefined' || isReducedMotionPreferred()) return;
  const now = performance.now();
  const prev = lastMoteSpawnAt.get(el) || 0;
  if (now - prev < 110) return;
  lastMoteSpawnAt.set(el, now);

  const count = Math.random() > 0.45 ? 2 : 1;
  for (let i = 0; i < count; i++) {
    const mote = document.createElement('span');
    mote.setAttribute('aria-hidden', 'true');
    mote.className = 'byb-sheen-mote';
    const size = 2.5 + Math.random() * 2.5;
    const jitterX = (Math.random() - 0.5) * 26;
    const jitterY = (Math.random() - 0.5) * 18;
    const driftX = (Math.random() - 0.5) * 28;
    const driftY = -(16 + Math.random() * 22);
    const color = SHEEN_MOTE_COLORS[Math.floor(Math.random() * SHEEN_MOTE_COLORS.length)];
    mote.style.left = `${relX + jitterX}px`;
    mote.style.top = `${relY + jitterY}px`;
    mote.style.width = `${size.toFixed(1)}px`;
    mote.style.height = `${size.toFixed(1)}px`;
    mote.style.backgroundColor = color;
    mote.style.color = color;
    mote.style.setProperty('--mdx', `${driftX.toFixed(1)}px`);
    mote.style.setProperty('--mdy', `${driftY.toFixed(1)}px`);
    el.appendChild(mote);
    window.setTimeout(() => {
      mote.remove();
    }, 780);
  }
}

/**
 * Zero-rerender pointer spotlight, subtle 3D elevation tilt, and particle sheen emitter
 * for `.byb-interactive-card` surfaces.
 */
export function handleSpotlightMove(e: React.MouseEvent<HTMLElement>): void {
  const el = e.currentTarget;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  const relX = e.clientX - rect.left;
  const relY = e.clientY - rect.top;
  const pctX = (relX / rect.width) * 100;
  const pctY = (relY / rect.height) * 100;
  el.style.setProperty('--mx', `${pctX.toFixed(1)}%`);
  el.style.setProperty('--my', `${pctY.toFixed(1)}%`);
  if (!isReducedMotionPreferred()) {
    const rx = ((0.5 - relY / rect.height) * 4.4).toFixed(2);
    const ry = ((relX / rect.width - 0.5) * 5.2).toFixed(2);
    el.style.setProperty('--rx', `${rx}deg`);
    el.style.setProperty('--ry', `${ry}deg`);
    spawnHoverSheenMote(el, relX, relY);
  }
}

/**
 * Smoothly levels a hovered `.byb-interactive-card` back to flat rest when pointer exits.
 */
export function handleSpotlightLeave(e: React.MouseEvent<HTMLElement>): void {
  const el = e.currentTarget;
  el.style.setProperty('--rx', '0deg');
  el.style.setProperty('--ry', '0deg');
}

/* ============================================================================
 * 4D PROCEDURAL SPATIAL AMBIENT SOUNDSCAPES (ZERO EXTERNAL AUDIO FILES)
 * ========================================================================== */

export type AmbientSoundscapeId =
  | 'off'
  | 'campus-breeze'
  | 'rain-cozy'
  | 'starlight-hologram'
  | 'library-calm';

export const AMBIENT_SOUNDSCAPE_OPTIONS: Array<{
  id: AmbientSoundscapeId;
  label: string;
  description: string;
}> = [
  { id: 'off', label: 'Silent', description: 'Ambient soundscape off' },
  { id: 'campus-breeze', label: 'Campus Breeze', description: 'Gentle sunlit breeze and soft courtyard air' },
  { id: 'rain-cozy', label: 'Cozy Rain', description: 'Warm window rainfall for calm focus' },
  { id: 'starlight-hologram', label: 'Starlight Lab', description: 'Soft futuristic harmonic shimmer' },
  { id: 'library-calm', label: 'Quiet Library', description: 'Warm acoustic study room stillness' },
];

let activeSoundscape: AmbientSoundscapeId = 'off';
let activeAmbientCleanup: (() => void) | null = null;

function createNoiseBuffer(ctx: AudioContext, color: 'pink' | 'brown'): AudioBuffer {
  const seconds = 2;
  const length = ctx.sampleRate * seconds;
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  if (color === 'brown') {
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = Math.max(-1, Math.min(1, last * 3.2));
    }
  } else {
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.1848) * 0.11));
    }
  }
  return buffer;
}

export function getActiveSoundscape(): AmbientSoundscapeId {
  return activeSoundscape;
}

export function stopAmbientSoundscape(): void {
  activeSoundscape = 'off';
  if (activeAmbientCleanup) {
    const fn = activeAmbientCleanup;
    activeAmbientCleanup = null;
    try {
      fn();
    } catch {
      // ignore cleanup race
    }
  }
}

export function startAmbientSoundscape(preset: AmbientSoundscapeId): void {
  stopAmbientSoundscape();
  if (preset === 'off' || !isSfxEnabled()) {
    activeSoundscape = 'off';
    return;
  }

  const ctx = getAudioContext();
  if (!ctx) {
    activeSoundscape = 'off';
    return;
  }

  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const master = ctx.createGain();
    const targetGain =
      preset === 'rain-cozy'
        ? 0.032
        : preset === 'starlight-hologram'
        ? 0.022
        : preset === 'library-calm'
        ? 0.024
        : 0.028;

    master.gain.setValueAtTime(0.0001, now);
    master.gain.linearRampToValueAtTime(targetGain, now + 0.45);
    master.connect(ctx.destination);

    const stoppables: Array<{ stop: (when?: number) => void; disconnect: () => void }> = [];
    const nodes: AudioNode[] = [master];

    if (preset === 'campus-breeze' || preset === 'rain-cozy' || preset === 'library-calm') {
      const src = ctx.createBufferSource();
      src.buffer = createNoiseBuffer(ctx, preset === 'rain-cozy' ? 'pink' : 'brown');
      src.loop = true;

      const filter = ctx.createBiquadFilter();
      if (preset === 'rain-cozy') {
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(920, now);
        filter.Q.setValueAtTime(0.65, now);
      } else if (preset === 'library-calm') {
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(220, now);
      } else {
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(340, now);
        filter.Q.setValueAtTime(0.9, now);
      }

      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(preset === 'rain-cozy' ? 0.16 : 0.11, now);
      lfoGain.gain.setValueAtTime(preset === 'rain-cozy' ? 140 : 95, now);
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);

      src.connect(filter);
      filter.connect(master);
      src.start(now);
      lfo.start(now);

      stoppables.push(src, lfo);
      nodes.push(filter, lfoGain);
    }

    if (preset === 'starlight-hologram' || preset === 'campus-breeze' || preset === 'library-calm') {
      const freqs =
        preset === 'starlight-hologram'
          ? [174.61, 261.63, 392.0]
          : preset === 'campus-breeze'
          ? [261.63, 392.0]
          : [196.0];
      const padGain = ctx.createGain();
      padGain.gain.setValueAtTime(preset === 'starlight-hologram' ? 0.42 : 0.18, now);
      const padFilter = ctx.createBiquadFilter();
      padFilter.type = 'lowpass';
      padFilter.frequency.setValueAtTime(preset === 'starlight-hologram' ? 680 : 420, now);
      padGain.connect(padFilter);
      padFilter.connect(master);
      nodes.push(padGain, padFilter);

      freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f + (idx === 1 ? 0.35 : 0), now);
        osc.connect(padGain);
        osc.start(now);
        stoppables.push(osc);
      });
    }

    activeSoundscape = preset;
    activeAmbientCleanup = () => {
      try {
        const t = ctx.currentTime;
        master.gain.cancelScheduledValues(t);
        master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), t);
        master.gain.linearRampToValueAtTime(0.0001, t + 0.18);
        window.setTimeout(() => {
          for (const s of stoppables) {
            try {
              s.stop();
              s.disconnect();
            } catch {
              // already stopped
            }
          }
          for (const n of nodes) {
            try {
              n.disconnect();
            } catch {
              // ignore
            }
          }
        }, 210);
      } catch {
        // ignore audio context closed
      }
    };
  } catch {
    activeSoundscape = 'off';
  }
}

