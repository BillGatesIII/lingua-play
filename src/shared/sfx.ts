import { loadProgress } from './storage';

export type SfxKind =
  | 'pop'
  | 'remove'
  | 'step'
  | 'tick'
  | 'coin'
  | 'splash'
  | 'bonk'
  | 'oops'
  | 'surprise'
  | 'levelUp'
  | 'toot';

const MAX_PENDING_SFX_MS = 350;

let audioCtx: AudioContext | null = null;
let unlockBound = false;
let sfxGen = 0;

const isPausedState = (state: AudioContextState | string): boolean =>
  state === 'suspended' || state === 'interrupted';

function getAudioContextCtor(): typeof AudioContext | undefined {
  if (typeof window === 'undefined') return undefined;
  return window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
}

function getAudioContext(): AudioContext | null {
  const Ctor = getAudioContextCtor();
  if (!Ctor) return null;
  if (audioCtx && audioCtx.state === 'closed') {
    audioCtx = null;
  }
  if (!audioCtx) {
    try {
      audioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  return audioCtx;
}

/** Cancels any pending SFX waiting on a suspended AudioContext.resume(). */
export function cancelPendingSfx(): void {
  sfxGen += 1;
}

/** @internal Clears cached AudioContext state between unit tests. */
export function resetSfxForTest(): void {
  audioCtx = null;
  unlockBound = false;
  sfxGen += 1;
}

export function bindAudioUnlock(): void {
  if (unlockBound || typeof document === 'undefined' || !getAudioContextCtor()) return;
  unlockBound = true;
  const detach = () => {
    document.removeEventListener('pointerdown', unlock);
    document.removeEventListener('keydown', unlock);
    document.removeEventListener('click', unlock);
  };
  const unlock = () => {
    if (!loadProgress().settings.sound) return;
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'running') {
      detach();
    } else if (isPausedState(ctx.state)) {
      try {
        void Promise.resolve(ctx.resume()).then(() => {
          if (ctx.state === 'running') detach();
        }).catch(() => {});
      } catch {
        /* ignore */
      }
    }
  };
  document.addEventListener('pointerdown', unlock, { passive: true });
  document.addEventListener('keydown', unlock, { passive: true });
  document.addEventListener('click', unlock, { passive: true });
}

interface ToneStep {
  delay: number;
  freqStart: number;
  freqEnd?: number;
  duration: number;
  gain: number;
  type?: OscillatorType;
}

function scheduleTones(ctx: AudioContext, steps: ToneStep[]): void {
  const base = ctx.currentTime;
  for (const s of steps) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const start = base + s.delay;
    const end = start + s.duration;
    osc.type = s.type ?? 'sine';
    osc.frequency.setValueAtTime(s.freqStart, start);
    if (s.freqEnd !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, s.freqEnd), end);
    }
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(s.gain, start + Math.min(0.012, s.duration * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, end);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.onended = () => {
      try {
        osc.disconnect();
        g.disconnect();
      } catch {
        /* ignore */
      }
    };
    osc.start(start);
    osc.stop(end + 0.01);
  }
}

function playSteps(ctx: AudioContext, steps: ToneStep[]): void {
  if (ctx.state === 'running') {
    scheduleTones(ctx, steps);
    return;
  }
  if (isPausedState(ctx.state)) {
    const token = ++sfxGen;
    const requestedAt = Date.now();
    try {
      void Promise.resolve(ctx.resume()).then(() => {
        if (token !== sfxGen) return;
        if (Date.now() - requestedAt > MAX_PENDING_SFX_MS) return;
        if (ctx.state === 'running' && loadProgress().settings.sound) {
          scheduleTones(ctx, steps);
        }
      }).catch(() => {});
    } catch {
      /* ignore */
    }
  }
}

function stepsForKind(kind: SfxKind): ToneStep[] {
  switch (kind) {
    case 'pop':
      return [{ delay: 0, freqStart: 340, freqEnd: 620, duration: 0.065, gain: 0.09, type: 'sine' }];
    case 'remove':
      return [{ delay: 0, freqStart: 420, freqEnd: 210, duration: 0.065, gain: 0.08, type: 'sine' }];
    case 'step':
      return [{ delay: 0, freqStart: 240, freqEnd: 350, duration: 0.055, gain: 0.06, type: 'triangle' }];
    case 'tick':
      return [{ delay: 0, freqStart: 880, freqEnd: 380, duration: 0.03, gain: 0.07, type: 'triangle' }];
    case 'coin':
      return [
        { delay: 0, freqStart: 1046.5, duration: 0.06, gain: 0.07, type: 'sine' },
        { delay: 0.05, freqStart: 1318.5, duration: 0.12, gain: 0.07, type: 'sine' },
      ];
    case 'splash':
      return [
        { delay: 0, freqStart: 320, freqEnd: 580, duration: 0.07, gain: 0.08, type: 'sine' },
        { delay: 0.045, freqStart: 480, freqEnd: 740, duration: 0.08, gain: 0.06, type: 'sine' },
      ];
    case 'bonk':
      return [{ delay: 0, freqStart: 170, freqEnd: 85, duration: 0.11, gain: 0.1, type: 'triangle' }];
    case 'oops':
      return [
        { delay: 0, freqStart: 320, freqEnd: 210, duration: 0.1, gain: 0.08, type: 'triangle' },
        { delay: 0.09, freqStart: 220, freqEnd: 280, duration: 0.11, gain: 0.07, type: 'triangle' },
      ];
    case 'surprise':
      return [
        { delay: 0, freqStart: 523.25, duration: 0.08, gain: 0.08, type: 'sine' },
        { delay: 0.065, freqStart: 659.25, duration: 0.08, gain: 0.08, type: 'sine' },
        { delay: 0.13, freqStart: 783.99, duration: 0.09, gain: 0.08, type: 'sine' },
        { delay: 0.2, freqStart: 1046.5, duration: 0.16, gain: 0.09, type: 'sine' },
      ];
    case 'levelUp':
      return [
        { delay: 0, freqStart: 523.25, duration: 0.09, gain: 0.08, type: 'triangle' },
        { delay: 0.08, freqStart: 659.25, duration: 0.09, gain: 0.08, type: 'triangle' },
        { delay: 0.16, freqStart: 783.99, duration: 0.09, gain: 0.08, type: 'triangle' },
        { delay: 0.24, freqStart: 880, duration: 0.1, gain: 0.08, type: 'triangle' },
        { delay: 0.33, freqStart: 1046.5, duration: 0.25, gain: 0.1, type: 'sine' },
      ];
    case 'toot':
      return [
        { delay: 0, freqStart: 587.33, duration: 0.11, gain: 0.075, type: 'triangle' },
        { delay: 0.14, freqStart: 783.99, duration: 0.18, gain: 0.08, type: 'triangle' },
      ];
  }
}

export function playSfx(kind: SfxKind): void {
  if (!loadProgress().settings.sound) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  playSteps(ctx, stepsForKind(kind));
}

/** Plays a warm melodic chime at `freqHz` (used by Melody Reef, Star Observatory, etc.). */
export function playNote(
  freqHz: number,
  duration = 0.24,
  type: OscillatorType = 'triangle',
): void {
  if (!loadProgress().settings.sound) return;
  if (!Number.isFinite(freqHz) || freqHz <= 0) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  const freq = Math.max(80, Math.min(2400, freqHz));
  const dur = Number.isFinite(duration) ? Math.max(0.03, Math.min(2.0, duration)) : 0.24;
  playSteps(ctx, [
    { delay: 0, freqStart: freq, duration: dur, gain: 0.085, type },
    { delay: 0, freqStart: freq * 2, duration: Math.max(0.02, dur * 0.45), gain: 0.028, type: 'sine' },
  ]);
}
