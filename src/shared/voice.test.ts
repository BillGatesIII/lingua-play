import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearProgress, updateProgress } from './storage';
import { cancelPendingSfx, playSfx, resetSfxForTest } from './sfx';
import { resetSpeechSession } from './speechDirector';
import { addHoverVoice, cancelPendingCoalesce, cleanSpeechText, pickEnglishVoice, speakEnglish, stopSpeech } from './voice';

describe('voice & speech bubble', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    clearProgress();
    document.body.innerHTML = '';
    resetSfxForTest();
    stopSpeech();
    resetSpeechSession();
  });

  afterEach(() => {
    stopSpeech();
    resetSpeechSession();
    resetSfxForTest();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('strips emojis cleanly for speech synthesis', () => {
    expect(cleanSpeechText('🍎 Two apples! 🎉')).toBe('Two apples!');
    expect(cleanSpeechText('Treasure! 💎 You found it!')).toBe('Treasure! You found it!');
  });

  it('prefers British English voices over American English voices', () => {
    const voices = [
      { lang: 'es-ES', name: 'Monica', localService: true },
      { lang: 'en-US', name: 'Microsoft Aria Online (Natural) - English (United States)', localService: false },
      { lang: 'en-US', name: 'Google US English', localService: false },
      { lang: 'en-GB', name: 'Microsoft Hazel - English (United Kingdom)', localService: true },
      { lang: 'en-GB', name: 'Google UK English Female', localService: false },
    ] as SpeechSynthesisVoice[];
    expect(pickEnglishVoice(voices)?.name).toBe('Google UK English Female');

    const withNaturalUk = [
      ...voices,
      { lang: 'en-GB', name: 'Microsoft Libby Online (Natural) - English (United Kingdom)', localService: false },
    ] as SpeechSynthesisVoice[];
    expect(pickEnglishVoice(withNaturalUk)?.name).toBe('Microsoft Libby Online (Natural) - English (United Kingdom)');

    const androidUk = [
      { lang: 'en_US', name: 'English United States', localService: true },
      { lang: 'en_GB', name: 'English United Kingdom', localService: true },
    ] as SpeechSynthesisVoice[];
    expect(pickEnglishVoice(androidUk)?.lang).toBe('en_GB');

    const usFallback = [
      { lang: 'es-ES', name: 'Monica', localService: true },
      { lang: 'en-US', name: 'Google US English', localService: false },
    ] as SpeechSynthesisVoice[];
    expect(pickEnglishVoice(usFallback)?.name).toBe('Google US English');

    expect(pickEnglishVoice([{ lang: 'es-ES', name: 'Monica' }] as SpeechSynthesisVoice[])).toBeNull();
  });

  it('speaks via speechSynthesis in en-GB without showing a popup bubble when sound is enabled (either voice or bubble)', () => {
    const speak = vi.fn();
    const cancel = vi.fn();
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: { speak, cancel, getVoices: () => [] },
    });
    class MockUtterance {
      text: string;
      lang = '';
      rate = 1;
      pitch = 1;
      voice: SpeechSynthesisVoice | null = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(t: string) {
        this.text = t;
      }
    }
    vi.stubGlobal('SpeechSynthesisUtterance', MockUtterance);

    const anchor = document.createElement('button');
    document.body.append(anchor);
    speakEnglish('Two apples!', { anchor, mode: 'click' });

    expect(document.querySelector('.voice-bubble')).toBeNull();
    expect(speak).toHaveBeenCalledTimes(1);
    expect((speak.mock.calls[0][0] as MockUtterance).lang).toBe('en-GB');
  });

  it('shows visual bubble silently when sound is muted', () => {
    const speak = vi.fn();
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: { speak, cancel: vi.fn(), getVoices: () => [] },
    });
    updateProgress((p) => { p.settings.sound = false; });

    speakEnglish('Red', { mode: 'click' });
    const bubble = document.querySelector<HTMLElement>('.voice-bubble');
    expect(bubble?.hidden).toBe(false);
    expect(bubble?.getAttribute('lang')).toBe('en');
    expect(bubble?.textContent).toContain('Red');
    expect(speak).not.toHaveBeenCalled();

    vi.advanceTimersByTime(5000);
    expect(bubble?.hidden).toBe(true);
  });

  it('triggers hover speech after delay (showing bubble when TTS is unavailable) and cancels on pointer leave', () => {
    const btn = document.createElement('button');
    document.body.append(btn);
    addHoverVoice(btn, 'apple', 140);

    btn.dispatchEvent(new MouseEvent('pointerenter', { bubbles: false }));
    vi.advanceTimersByTime(100);
    expect(document.querySelector('.voice-bubble')).toBeNull();

    btn.dispatchEvent(new MouseEvent('pointerleave'));
    vi.advanceTimersByTime(100);
    expect(document.querySelector('.voice-bubble')).toBeNull();

    btn.dispatchEvent(new MouseEvent('pointerenter', { bubbles: false }));
    vi.advanceTimersByTime(150);
    const bubble = document.querySelector<HTMLElement>('.voice-bubble');
    expect(bubble?.hidden).toBe(false);
    expect(bubble?.textContent).toContain('apple');
  });

  it('supports audio-only hover voice with showBubble: false and hides any prior bubble when speaking', () => {
    const speak = vi.fn();
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: { speak, cancel: vi.fn(), getVoices: () => [] },
    });
    class MockUtterance {
      text: string;
      lang = '';
      rate = 1;
      pitch = 1;
      voice: SpeechSynthesisVoice | null = null;
      onstart: (() => void) | null = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(t: string) {
        this.text = t;
      }
    }
    vi.stubGlobal('SpeechSynthesisUtterance', MockUtterance);

    const card = document.createElement('div');
    document.body.append(card);
    addHoverVoice(card, 'Market Quest', { delayMs: 120, role: 'vocab', showBubble: false, allowFastHover: true });

    card.dispatchEvent(new MouseEvent('pointerenter', { bubbles: false }));
    vi.advanceTimersByTime(150);

    expect(speak).toHaveBeenCalledTimes(1);
    expect((speak.mock.calls[0][0] as MockUtterance).text).toBe('Market Quest');
    expect(document.querySelector('.voice-bubble')).toBeNull();

    // If a silent bubble was previously visible, audio hover hides it when speaking
    speakEnglish('Hello!', { mode: 'click', silent: true });
    expect(document.querySelector<HTMLElement>('.voice-bubble')?.hidden).toBe(false);
    vi.advanceTimersByTime(2500);
    const card2 = document.createElement('div');
    document.body.append(card2);
    addHoverVoice(card2, 'Compass Island', { delayMs: 120, role: 'vocab', showBubble: false, allowFastHover: true });
    card2.dispatchEvent(new MouseEvent('pointerenter', { bubbles: false }));
    vi.advanceTimersByTime(150);
    expect(speak).toHaveBeenCalledTimes(2);
    expect(document.querySelector<HTMLElement>('.voice-bubble')?.hidden).toBe(true);
  });

  it('skips pending hover voice if the element is detached or disabled before delay elapses', () => {
    const speak = vi.fn();
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: { speak, cancel: vi.fn(), getVoices: () => [] },
    });
    class MockUtterance {
      text: string;
      constructor(t: string) { this.text = t; }
    }
    vi.stubGlobal('SpeechSynthesisUtterance', MockUtterance);

    const btn = document.createElement('button');
    document.body.append(btn);
    addHoverVoice(btn, 'apple', 140);
    btn.dispatchEvent(new MouseEvent('pointerenter', { bubbles: false }));
    btn.remove();
    vi.advanceTimersByTime(200);
    expect(document.querySelector('.voice-bubble')).toBeNull();
    expect(speak).not.toHaveBeenCalled();

    const btn2 = document.createElement('button');
    document.body.append(btn2);
    addHoverVoice(btn2, 'banana', 140);
    btn2.dispatchEvent(new MouseEvent('pointerenter', { bubbles: false }));
    btn2.disabled = true;
    vi.advanceTimersByTime(200);
    expect(document.querySelector('.voice-bubble')).toBeNull();
    expect(speak).not.toHaveBeenCalled();
  });

  it('safely handles playSfx when AudioContext is unavailable or muted', () => {
    expect(() => playSfx('surprise')).not.toThrow();
    updateProgress((p) => { p.settings.sound = false; });
    expect(() => playSfx('levelUp')).not.toThrow();
  });

  it('positions the bubble using untransformed offset dimensions so it stays inside the viewport', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 768 });

    speakEnglish('Warmup', { mode: 'click' });
    const bubble = document.querySelector<HTMLElement>('.voice-bubble')!;
    Object.defineProperty(bubble, 'offsetWidth', { configurable: true, value: 240 });
    Object.defineProperty(bubble, 'offsetHeight', { configurable: true, value: 50 });
    vi.spyOn(bubble, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, right: 204, bottom: 42.5, width: 204, height: 42.5, x: 0, y: 0, toJSON: () => ({}),
    });

    const anchor = document.createElement('button');
    document.body.append(anchor);
    vi.spyOn(anchor, 'getBoundingClientRect').mockReturnValue({
      left: 960, top: 200, right: 1010, bottom: 240, width: 50, height: 40, x: 960, y: 200, toJSON: () => ({}),
    });

    speakEnglish('Right edge clue', { anchor, mode: 'click' });
    expect(bubble.style.left).toBe('772px');
  });

  it('suppresses hover speech while click speech is active and allows another click to interrupt', () => {
    const utterances: { onend: (() => void) | null }[] = [];
    const synth = {
      speaking: false,
      pending: false,
      speak: vi.fn((u: { onend: (() => void) | null }) => {
        synth.speaking = true;
        utterances.push(u);
      }),
      cancel: vi.fn(() => {
        synth.speaking = false;
        synth.pending = false;
      }),
      getVoices: () => [],
    };
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: synth });
    class MockUtterance {
      text: string;
      lang = '';
      rate = 1;
      pitch = 1;
      voice: SpeechSynthesisVoice | null = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(t: string) {
        this.text = t;
      }
    }
    vi.stubGlobal('SpeechSynthesisUtterance', MockUtterance);

    speakEnglish('The train leaves at half past three.', { mode: 'click' });
    expect(synth.speak).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.voice-bubble')).toBeNull();

    vi.advanceTimersByTime(500);
    speakEnglish('Plus five minutes', { mode: 'hover' });
    expect(synth.speak).toHaveBeenCalledTimes(1);
    expect(synth.cancel).toHaveBeenCalledTimes(1);

    speakEnglish('Four o clock', { mode: 'click' });
    expect(synth.speak).toHaveBeenCalledTimes(2);

    synth.speaking = false;
    utterances[utterances.length - 1]?.onend?.();
    vi.advanceTimersByTime(400);
    speakEnglish('Home', { mode: 'hover' });
    expect(synth.speak).toHaveBeenCalledTimes(3);
    expect(document.querySelector('.voice-bubble')).toBeNull();
  });

  it('does not burn hover cooldown when speech is blocked by autoplay (onerror without onstart)', () => {
    const utterances: { onstart: (() => void) | null; onerror: (() => void) | null }[] = [];
    const speak = vi.fn((u: { onstart: (() => void) | null; onerror: (() => void) | null }) => {
      utterances.push(u);
    });
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: { speak, cancel: vi.fn(), getVoices: () => [] },
    });
    class MockUtterance {
      text: string;
      lang = '';
      rate = 1;
      pitch = 1;
      voice: SpeechSynthesisVoice | null = null;
      onstart: (() => void) | null = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(t: string) {
        this.text = t;
      }
    }
    vi.stubGlobal('SpeechSynthesisUtterance', MockUtterance);

    speakEnglish('Market Quest', { mode: 'hover', role: 'vocab' });
    expect(speak).toHaveBeenCalledTimes(1);
    utterances[0].onerror?.();

    // Autoplay-blocked hover stays quiet (no popup flash) and does not burn cooldown
    expect(document.querySelector('.voice-bubble')).toBeNull();

    speakEnglish('Market Quest', { mode: 'hover', role: 'vocab' });
    expect(speak).toHaveBeenCalledTimes(2);
  });

  it('clears priority speech lock and falls back to visual bubble when click speech errors before starting', () => {
    const utterances: { onstart: (() => void) | null; onerror: (() => void) | null }[] = [];
    const synth = {
      speaking: false,
      pending: false,
      speak: vi.fn((u: { onstart: (() => void) | null; onerror: (() => void) | null }) => {
        utterances.push(u);
      }),
      cancel: vi.fn(),
      getVoices: () => [],
    };
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: synth });
    class MockUtterance {
      text: string;
      lang = '';
      rate = 1;
      pitch = 1;
      voice: SpeechSynthesisVoice | null = null;
      onstart: (() => void) | null = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(t: string) {
        this.text = t;
      }
    }
    vi.stubGlobal('SpeechSynthesisUtterance', MockUtterance);

    speakEnglish('Two apples!', { mode: 'click' });
    expect(document.querySelector('.voice-bubble')).toBeNull();
    utterances[0].onerror?.();

    vi.advanceTimersByTime(400);
    expect(document.querySelector<HTMLElement>('.voice-bubble')?.hidden).toBe(false);
    expect(document.querySelector<HTMLElement>('.voice-bubble')?.textContent).toContain('Two apples!');

    // Wait for the fallback bubble to finish hiding before hover can take over
    vi.advanceTimersByTime(2000);
    speakEnglish('Orange', { mode: 'hover', role: 'vocab' });
    expect(synth.speak).toHaveBeenCalledTimes(2);
    expect(document.querySelector<HTMLElement>('.voice-bubble')?.hidden).toBe(true);
  });

  it('handles muted mode end-to-end (coalesced steps show bubble, priority bubble protected from hover, and sync throw falls back on click)', () => {
    const speak = vi.fn(() => { throw new Error('synth failure'); });
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: { speak, cancel: vi.fn(), getVoices: () => [] },
    });
    class MockUtterance {
      text: string;
      constructor(t: string) { this.text = t; }
    }
    vi.stubGlobal('SpeechSynthesisUtterance', MockUtterance);

    // Sync exception on click falls back to bubble; on hover stays quiet
    speakEnglish('Cheese', { mode: 'hover', role: 'vocab' });
    expect(document.querySelector('.voice-bubble')).toBeNull();

    speakEnglish('Two apples!', { mode: 'click' });
    expect(document.querySelector<HTMLElement>('.voice-bubble')?.hidden).toBe(false);
    expect(document.querySelector<HTMLElement>('.voice-bubble')?.textContent).toContain('Two apples!');

    // Emoji-only text with sound on still shows the visual bubble instead of silently dropping
    stopSpeech();
    resetSpeechSession();
    speak.mockReset();
    speakEnglish('🎉', { mode: 'click' });
    expect(speak).not.toHaveBeenCalled();
    expect(document.querySelector<HTMLElement>('.voice-bubble')?.textContent).toContain('🎉');

    // Muted mode: coalesced step shows settled bubble after 420ms and protects it from immediate hover overwrite
    stopSpeech();
    resetSpeechSession();
    updateProgress((p) => { p.settings.sound = false; });
    speakEnglish('half a cup of milk', { mode: 'click', role: 'step', coalesceKey: 'recipe-jug' });
    expect(document.querySelector<HTMLElement>('.voice-bubble')?.hidden).toBe(true);
    vi.advanceTimersByTime(450);
    expect(document.querySelector<HTMLElement>('.voice-bubble')?.hidden).toBe(false);
    expect(document.querySelector<HTMLElement>('.voice-bubble')?.textContent).toContain('half a cup of milk');

    vi.advanceTimersByTime(500);
    speakEnglish('carrot', { mode: 'hover', role: 'vocab' });
    expect(document.querySelector<HTMLElement>('.voice-bubble')?.textContent).toContain('half a cup of milk');
  });

  it('waits for a suspended AudioContext to resume before scheduling tones, and skips if muted meanwhile', async () => {
    let resolveResume!: () => void;
    const oscStart = vi.fn();
    const mockCtx = {
      state: 'suspended' as AudioContextState,
      currentTime: 0,
      destination: {},
      resume: vi.fn(() => new Promise<void>((resolve) => {
        resolveResume = () => {
          mockCtx.state = 'running';
          mockCtx.currentTime = 0.05;
          resolve();
        };
      })),
      createOscillator: vi.fn(() => ({
        type: 'sine',
        frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect: vi.fn(),
        start: oscStart,
        stop: vi.fn(),
      })),
      createGain: vi.fn(() => ({
        gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect: vi.fn(),
      })),
    };
    vi.stubGlobal('AudioContext', vi.fn(function () { return mockCtx; }));

    playSfx('pop');
    expect(mockCtx.resume).toHaveBeenCalledTimes(1);
    expect(oscStart).not.toHaveBeenCalled();

    resolveResume();
    await Promise.resolve();
    expect(oscStart).toHaveBeenCalledTimes(1);
    expect(oscStart).toHaveBeenCalledWith(0.05);

    // If sound is muted while resume is pending, do not schedule tones after resume resolves
    mockCtx.state = 'suspended';
    playSfx('pop');
    updateProgress((p) => { p.settings.sound = false; });
    resolveResume();
    await Promise.resolve();
    expect(oscStart).toHaveBeenCalledTimes(1);

    // Closed AudioContext is recreated automatically
    updateProgress((p) => { p.settings.sound = true; });
    mockCtx.state = 'closed';
    const oscStart2 = vi.fn();
    const mockCtx2 = { ...mockCtx, state: 'running' as AudioContextState, createOscillator: vi.fn(() => ({
      type: 'sine',
      frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
      start: oscStart2,
      stop: vi.fn(),
    })) };
    vi.stubGlobal('AudioContext', vi.fn(function () { return mockCtx2; }));
    playSfx('pop');
    expect(oscStart2).toHaveBeenCalledTimes(1);
  });

  it('drops stale or superseded SFX queued while AudioContext is suspended', async () => {
    const resolvers: (() => void)[] = [];
    const oscStart = vi.fn();
    const mockCtx = {
      state: 'suspended' as AudioContextState,
      currentTime: 0.05,
      destination: {},
      resume: vi.fn(() => new Promise<void>((res) => {
        resolvers.push(() => {
          mockCtx.state = 'running';
          res();
        });
      })),
      createOscillator: vi.fn(() => ({
        type: 'sine',
        frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: oscStart,
        stop: vi.fn(),
        onended: null as (() => void) | null,
      })),
      createGain: vi.fn(() => ({
        gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect: vi.fn(),
        disconnect: vi.fn(),
      })),
    };
    vi.stubGlobal('AudioContext', vi.fn(function () { return mockCtx; }));

    // Multiple rapid calls while suspended only play the latest once resume resolves
    playSfx('pop');
    playSfx('pop');
    playSfx('pop');
    for (const r of resolvers.splice(0)) r();
    await Promise.resolve();
    expect(oscStart).toHaveBeenCalledTimes(1);

    // Stale SFX after TTL (> 350ms) is dropped
    mockCtx.state = 'suspended';
    playSfx('pop');
    vi.advanceTimersByTime(500);
    for (const r of resolvers.splice(0)) r();
    await Promise.resolve();
    expect(oscStart).toHaveBeenCalledTimes(1);

    // Mute + quick unmute via cancelPendingSfx drops pre-mute SFX
    mockCtx.state = 'suspended';
    playSfx('pop');
    cancelPendingSfx();
    for (const r of resolvers.splice(0)) r();
    await Promise.resolve();
    expect(oscStart).toHaveBeenCalledTimes(1);
  });

  it('tracks hover timer ownership, recovers from sync synth.speak throws, and keeps cached voices on empty voiceschanged', () => {
    const voicesChangedListeners: (() => void)[] = [];
    const ukVoice = { name: 'Google UK English Female', lang: 'en-GB', localService: false } as SpeechSynthesisVoice;
    let voiceList: SpeechSynthesisVoice[] = [ukVoice];
    let shouldThrow = true;
    class MockUtterance {
      text: string;
      lang = '';
      rate = 1;
      pitch = 1;
      voice: SpeechSynthesisVoice | null = null;
      onstart: (() => void) | null = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(t: string) { this.text = t; }
    }
    const speak = vi.fn((_u: MockUtterance) => {
      if (shouldThrow) {
        shouldThrow = false;
        throw new Error('sync synth error');
      }
    });
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: {
        speaking: false,
        pending: false,
        speak,
        cancel: vi.fn(),
        getVoices: () => voiceList,
        addEventListener: (_type: string, cb: () => void) => { voicesChangedListeners.push(cb); },
      },
    });
    vi.stubGlobal('SpeechSynthesisUtterance', MockUtterance);

    // Sync throw does not burn SAME_TEXT_COOLDOWN_MS on immediate retry
    speakEnglish('apple', { mode: 'hover' });
    expect(speak).toHaveBeenCalledTimes(1);
    speakEnglish('apple', { mode: 'hover' });
    expect(speak).toHaveBeenCalledTimes(2);
    expect(speak.mock.calls[1][0].voice).toBe(ukVoice);

    // Empty voiceschanged event preserves cached voices
    voiceList = [];
    for (const cb of voicesChangedListeners) cb();
    vi.advanceTimersByTime(10000);
    speakEnglish('pear', { mode: 'click' });
    expect(speak.mock.calls[2][0].voice).toBe(ukVoice);

    // pointerleave on A does not cancel a newer pending hover on B
    vi.advanceTimersByTime(10000);
    const btnA = document.createElement('button');
    const btnB = document.createElement('button');
    document.body.append(btnA, btnB);
    addHoverVoice(btnA, 'carrot', 150);
    addHoverVoice(btnB, 'banana', 150);
    btnA.dispatchEvent(new MouseEvent('pointerenter', { bubbles: false }));
    btnB.dispatchEvent(new MouseEvent('pointerenter', { bubbles: false }));
    btnA.dispatchEvent(new MouseEvent('pointerleave', { bubbles: false }));
    vi.advanceTimersByTime(200);
    expect(speak).toHaveBeenCalledTimes(4);
    expect(speak.mock.calls[3][0].text).toBe('banana');
    delete (window as unknown as Record<string, unknown>).speechSynthesis;
  });

  it('expires stuck priority speech via watchdog even when synth.speaking stays true, and scopes cancelPendingCoalesce by key', () => {
    class MockUtterance {
      text: string;
      onstart: (() => void) | null = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(t: string) { this.text = t; }
    }
    const speak = vi.fn((_u: MockUtterance) => {});
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: {
        speaking: true,
        pending: false,
        speak,
        cancel: vi.fn(),
        getVoices: () => [],
      },
    });
    vi.stubGlobal('SpeechSynthesisUtterance', MockUtterance);
    try {
      // Stuck speaking=true blocks hover initially, then unblocks after PRIORITY_UTTERANCE_MAX_MS (15s)
      speakEnglish('Train departs', { mode: 'click' });
      expect(speak).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(2000);
      speakEnglish('apple', { mode: 'hover' });
      expect(speak).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(14_000);
      speakEnglish('apple', { mode: 'hover' });
      expect(speak).toHaveBeenCalledTimes(2);

      // cancelPendingCoalesce(key) only cancels matching key
      speakEnglish('half a cup of milk', { mode: 'click', role: 'step', coalesceKey: 'recipe-jug' });
      cancelPendingCoalesce('recipe-ing');
      vi.advanceTimersByTime(500);
      expect(speak).toHaveBeenCalledTimes(3);
      expect(speak.mock.calls[2][0].text).toBe('half a cup of milk');
    } finally {
      delete (window as unknown as Record<string, unknown>).speechSynthesis;
    }
  });

  it('invokes onDone after speech finishes, immediately when muted, and cancels cleanly on stopSpeech', () => {
    const utterances: { onend: (() => void) | null; onerror: (() => void) | null }[] = [];
    class MockUtterance {
      text: string;
      lang = '';
      rate = 1;
      pitch = 1;
      voice: SpeechSynthesisVoice | null = null;
      onstart: (() => void) | null = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(t: string) { this.text = t; }
    }
    const synth = {
      speaking: false,
      pending: false,
      speak: vi.fn((u: MockUtterance) => { utterances.push(u); }),
      cancel: vi.fn(),
      getVoices: () => [],
    };
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: synth });
    vi.stubGlobal('SpeechSynthesisUtterance', MockUtterance);
    try {
      const done1 = vi.fn();
      speakEnglish('Listen and repeat!', { mode: 'event', role: 'event', onDone: done1 });
      expect(done1).not.toHaveBeenCalled();
      utterances[0].onend?.();
      utterances[0].onend?.();
      expect(done1).toHaveBeenCalledTimes(1);
      expect(done1).toHaveBeenCalledWith('end');

      // Cancelled via stopSpeech suppresses stale onDone
      const done2 = vi.fn();
      speakEnglish('Play it backwards!', { mode: 'event', role: 'event', onDone: done2 });
      stopSpeech();
      utterances[1].onend?.();
      vi.advanceTimersByTime(15_000);
      expect(done2).not.toHaveBeenCalled();

      // Preemption by new speech notifies the waiting caller with 'preempted' so UI unlocks
      const donePreempted = vi.fn();
      const doneNext = vi.fn();
      speakEnglish('First melody prompt', { mode: 'event', role: 'event', onDone: donePreempted });
      speakEnglish('Interrupting prompt', { mode: 'click', role: 'explicit', onDone: doneNext });
      expect(donePreempted).toHaveBeenCalledTimes(1);
      expect(donePreempted).toHaveBeenCalledWith('preempted');
      utterances[utterances.length - 1].onerror?.();
      expect(doneNext).toHaveBeenCalledTimes(1);
      expect(doneNext).toHaveBeenCalledWith('error');

      // Hung utterance without onend/onerror resolves with 'timeout' even if cancel() synchronously fires onerror
      const doneTimeout = vi.fn();
      synth.cancel.mockClear();
      speakEnglish('Hung utterance', { mode: 'event', role: 'event', onDone: doneTimeout });
      const hungUtterance = utterances[utterances.length - 1];
      synth.cancel.mockImplementationOnce(() => {
        hungUtterance.onerror?.();
      });
      vi.advanceTimersByTime(15_000);
      expect(doneTimeout).toHaveBeenCalledTimes(1);
      expect(doneTimeout).toHaveBeenCalledWith('timeout');
      expect(synth.cancel).toHaveBeenCalled();

      // Muted fires onDone immediately with 'skipped'
      updateProgress((p) => { p.settings.sound = false; });
      const done3 = vi.fn();
      speakEnglish('Listen now!', { mode: 'event', role: 'event', onDone: done3 });
      expect(done3).toHaveBeenCalledTimes(1);
      expect(done3).toHaveBeenCalledWith('skipped');
    } finally {
      delete (window as unknown as Record<string, unknown>).speechSynthesis;
    }
  });
});
