import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { playNote, resetSfxForTest } from './sfx';
import { clearProgress, updateProgress } from './storage';

interface MockOsc {
  type: OscillatorType;
  frequency: { setValueAtTime: ReturnType<typeof vi.fn>; exponentialRampToValueAtTime: ReturnType<typeof vi.fn> };
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  onended: (() => void) | null;
}

function installMockAudioContext() {
  const oscs: MockOsc[] = [];
  class MockAudioContext {
    state: AudioContextState = 'running';
    currentTime = 1;
    destination = {};
    createOscillator() {
      const osc: MockOsc = {
        type: 'sine',
        frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null,
      };
      oscs.push(osc);
      return osc;
    }
    createGain() {
      return {
        gain: {
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
    }
    resume = vi.fn().mockResolvedValue(undefined);
  }
  vi.stubGlobal('AudioContext', MockAudioContext);
  return oscs;
}

describe('sfx playNote safety & mute handling', () => {
  beforeEach(() => {
    localStorage.clear();
    clearProgress();
    resetSfxForTest();
  });

  afterEach(() => {
    resetSfxForTest();
    vi.unstubAllGlobals();
  });

  it('respects muted setting and rejects non-finite or non-positive frequencies', () => {
    const oscs = installMockAudioContext();
    playNote(Number.NaN);
    playNote(0);
    playNote(-440);
    playNote(Number.POSITIVE_INFINITY);
    expect(oscs).toHaveLength(0);

    updateProgress((p) => { p.settings.sound = false; });
    playNote(440, 0.25);
    expect(oscs).toHaveLength(0);
  });

  it('clamps frequency and duration safely and plays fundamental + overtone', () => {
    const oscs = installMockAudioContext();
    playNote(20, 99, 'sine');
    expect(oscs).toHaveLength(2);
    expect(oscs[0].frequency.setValueAtTime).toHaveBeenCalledWith(80, 1);
    expect(oscs[0].stop).toHaveBeenCalledWith(1 + 2.0 + 0.01);

    playNote(5000, -5, 'triangle');
    expect(oscs).toHaveLength(4);
    expect(oscs[2].frequency.setValueAtTime).toHaveBeenCalledWith(2400, 1);
    expect(oscs[2].stop).toHaveBeenCalledWith(1 + 0.03 + 0.01);
  });
});
