import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Button, SpeakButton } from '../ui/components';
import { mulberry32 } from './rng';
import {
  createGameDirector, decideSpeech, getTopicExposure, nextParrotGreeting, recordSpoken,
  resetParrotGreeting, resetSpeechSession,
} from './speechDirector';
import { clearProgress } from './storage';
import { speakEnglish, stopSpeech } from './voice';

function mockSpeechSynthesis(): string[] {
  const spoken: string[] = [];
  Object.defineProperty(window, 'speechSynthesis', {
    configurable: true,
    value: {
      speaking: false,
      pending: false,
      speak: vi.fn((u: { text: string }) => { spoken.push(u.text); }),
      cancel: vi.fn(),
      getVoices: () => [],
    },
  });
  class MockUtterance {
    text: string;
    lang = '';
    rate = 1;
    pitch = 1;
    voice: SpeechSynthesisVoice | null = null;
    onend: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor(t: string) { this.text = t; }
  }
  vi.stubGlobal('SpeechSynthesisUtterance', MockUtterance);
  return spoken;
}

describe('speechDirector (Layer 1 intelligent speech)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-22T11:00:00Z'));
    localStorage.clear();
    clearProgress();
    document.body.innerHTML = '';
    stopSpeech();
    resetSpeechSession();
    resetParrotGreeting();
  });

  afterEach(() => {
    stopSpeech();
    resetSpeechSession();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('keeps chrome hovers completely quiet so UI buttons do not flash popups or nag', () => {
    const decision = decideSpeech({ role: 'chrome', mode: 'hover', topic: 'Home', now: Date.now() });
    expect(decision).toEqual({ showBubble: false, speakAudio: false });
  });

  it('paces single-word vocab hovers calmly while keeping homepage cards snappy', () => {
    const t0 = Date.now();
    expect(decideSpeech({ role: 'vocab', mode: 'hover', topic: 'apple', text: 'apple', now: t0 })).toEqual({
      showBubble: true, speakAudio: true,
    });
    recordSpoken('apple', 'hover', t0, 'vocab');
    expect(getTopicExposure('Apple!')).toBe(1);

    // Rapid hover onto another single word within 6s stays completely quiet (no bubble either)
    expect(decideSpeech({ role: 'vocab', mode: 'hover', topic: 'banana', text: 'banana', now: t0 + 3000 })).toEqual({
      showBubble: false, speakAudio: false,
    });

    // Homepage cards with allowFastHover stay responsive after 1.8s
    expect(decideSpeech({
      role: 'vocab', mode: 'hover', topic: 'Market Quest', text: 'Market Quest', now: t0 + 2000, allowFastHover: true,
    })).toEqual({
      showBubble: true, speakAudio: true,
    });

    // After 6.5s, a fresh single word in a game fires
    expect(decideSpeech({ role: 'vocab', mode: 'hover', topic: 'banana', text: 'banana', now: t0 + 6500 })).toEqual({
      showBubble: true, speakAudio: true,
    });

    // Repeating 'apple' after 20s stays quiet (needs 45s for 2nd single-word hover)
    expect(decideSpeech({ role: 'vocab', mode: 'hover', topic: 'apple', text: 'apple', now: t0 + 20_000 })).toEqual({
      showBubble: false, speakAudio: false,
    });

    // After 46s, 2nd exposure fires
    expect(decideSpeech({ role: 'vocab', mode: 'hover', topic: 'apple', text: 'apple', now: t0 + 46_000 })).toEqual({
      showBubble: true, speakAudio: true,
    });
    recordSpoken('apple', 'hover', t0 + 46_000, 'vocab');

    // 3rd exposure stays quiet until 120s refresher window
    expect(decideSpeech({ role: 'vocab', mode: 'hover', topic: 'apple', text: 'apple', now: t0 + 100_000 })).toEqual({
      showBubble: false, speakAudio: false,
    });
    expect(decideSpeech({ role: 'vocab', mode: 'hover', topic: 'apple', text: 'apple', now: t0 + 170_000 })).toEqual({
      showBubble: true, speakAudio: true,
    });

    // Sentence-length clues (> 3 words) use the 2.5s gap / 15s repeat window, while accented 3-word names stay short
    resetSpeechSession();
    const s0 = Date.now();
    const clue = 'Make a homemade pizza with cheese and mushrooms!';
    expect(decideSpeech({ role: 'vocab', mode: 'hover', topic: clue, text: clue, now: s0 })).toEqual({
      showBubble: true, speakAudio: true,
    });
    recordSpoken(clue, 'hover', s0, 'vocab');
    // Accented 3-word name ("Sofía the rabbit") is normalized as 3 tokens, so it obeys the 6s short-word gap
    expect(decideSpeech({
      role: 'vocab', mode: 'hover', topic: 'Sofía the rabbit', text: 'Sofía the rabbit', now: s0 + 3000,
    })).toEqual({
      showBubble: false, speakAudio: false,
    });
    // Another full sentence is allowed after 2.5s
    const clue2 = 'I fancy creamy ice cream with strawberries!';
    expect(decideSpeech({ role: 'vocab', mode: 'hover', topic: clue2, text: clue2, now: s0 + 3000 })).toEqual({
      showBubble: true, speakAudio: true,
    });
    // Repeating the first sentence is allowed after 15s
    expect(decideSpeech({ role: 'vocab', mode: 'hover', topic: clue, text: clue, now: s0 + 16_000 })).toEqual({
      showBubble: true, speakAudio: true,
    });
  });

  it('paces step clicks with a global gap and quiets familiar topics after 2 exposures', () => {
    const t0 = Date.now();
    expect(decideSpeech({ role: 'step', mode: 'click', topic: 'north', now: t0 })).toEqual({
      showBubble: true, speakAudio: true,
    });
    recordSpoken('north', 'click', t0, 'step');

    // Another step click right away (within 4.5s) stays quiet
    expect(decideSpeech({ role: 'step', mode: 'click', topic: 'east', now: t0 + 2000 })).toEqual({
      showBubble: false, speakAudio: false,
    });

    // After 5s, 2nd exposure of 'north' fires
    expect(decideSpeech({ role: 'step', mode: 'click', topic: 'north', now: t0 + 5000 })).toEqual({
      showBubble: true, speakAudio: true,
    });
    recordSpoken('north', 'click', t0 + 5000, 'step');

    // 3rd exposure of 'north' stays quiet for 60s
    expect(decideSpeech({ role: 'step', mode: 'click', topic: 'north', now: t0 + 15_000 })).toEqual({
      showBubble: false, speakAudio: false,
    });
    // Refreshes after 60s cooldown
    expect(decideSpeech({ role: 'step', mode: 'click', topic: 'north', now: t0 + 70_000 })).toEqual({
      showBubble: true, speakAudio: true,
    });
  });

  it('coalesces rapid step clicks so TTS speaks only the settled result once without popping up a bubble', () => {
    const spoken = mockSpeechSynthesis();

    speakEnglish('one apple', { mode: 'click', role: 'step', coalesceKey: 'market-bag' });
    vi.advanceTimersByTime(150);
    speakEnglish('two apples', { mode: 'click', role: 'step', coalesceKey: 'market-bag' });
    vi.advanceTimersByTime(150);
    speakEnglish('three apples', { mode: 'click', role: 'step', coalesceKey: 'market-bag' });

    expect(document.querySelector('.voice-bubble')).toBeNull();
    expect(spoken).toEqual([]);

    vi.advanceTimersByTime(450);
    expect(spoken).toEqual(['three apples']);
    expect(document.querySelector('.voice-bubble')).toBeNull();
  });

  it('cancels a pending coalesced step if an immediate event interrupts it', () => {
    const spoken = mockSpeechSynthesis();

    speakEnglish('three apples', { mode: 'click', role: 'step', coalesceKey: 'market-bag' });
    vi.advanceTimersByTime(150);
    speakEnglish('Spot on!', { mode: 'event' });
    vi.advanceTimersByTime(500);

    expect(spoken).toEqual(['Spot on!']);
  });

  it('varies game reactions without repeating back-to-back, celebrates streaks, and gives hints on 2nd mistake', () => {
    const director = createGameDirector(mulberry32(42));

    // Avoid immediate repeats from a pool
    const pool = ['Line A', 'Line B', 'Line C', 'Line D'];
    let prev = '';
    for (let i = 0; i < 12; i++) {
      const next = director.pickLine('test', pool);
      expect(next).not.toBe(prev);
      prev = next;
    }

    // 1st mistake uses firstMistakeLine; 2nd mistake switches to helpful hint
    const first = director.encourage('Look at the red hand!', 'Too early!');
    expect(first).toBe('Too early!');
    const second = director.encourage('Look at the red hand!', 'Too early!');
    expect(second).toContain('Look at the red hand!');

    // Solving after 2 mistakes triggers perseverance praise and resets mistakes & first-try streak
    const afterStruggle = director.celebrate('purple');
    expect(afterStruggle).toContain('Purple!');
    expect(director.mistakes).toBe(0);
    expect(director.streak).toBe(0);

    // 3 consecutive first-try solves trigger streak celebration
    director.celebrate();
    expect(director.streak).toBe(1);
    director.celebrate();
    expect(director.streak).toBe(2);
    const streakLine = director.celebrate();
    expect(director.streak).toBe(3);
    expect(streakLine.length).toBeGreaterThan(5);
  });

  it('quiets transitions after quietAfter and resets puzzle mistakes', () => {
    const director = createGameDirector(mulberry32(7));
    director.encourage('Hint text', 'Oops!');
    expect(director.mistakes).toBe(1);

    expect(director.transition('next', ['Line A', 'Line B'], 2)).not.toBeNull();
    expect(director.mistakes).toBe(0);
    expect(director.transition('next', ['Line A', 'Line B'], 2)).not.toBeNull();
    expect(director.transition('next', ['Line A', 'Line B'], 2)).not.toBeNull();
    expect(director.transition('next', ['Line A', 'Line B'], 2)).toBeNull();
  });

  it('keeps hover from stealing TTS while a coalesced step is pending', () => {
    const spoken = mockSpeechSynthesis();

    speakEnglish('three apples', { mode: 'click', role: 'step', coalesceKey: 'market-bag' });
    vi.advanceTimersByTime(380);
    // Past PRIORITY_GRACE_MS (350ms), but still before STEP_COALESCE_MS (420ms)
    speakEnglish('banana', { mode: 'hover', role: 'vocab' });
    expect(spoken).toEqual([]);

    vi.advanceTimersByTime(60);
    expect(spoken).toEqual(['three apples']);
  });

  it('keeps chrome Button hovers quiet and uses hoverText for SpeakButton without calling english() early', () => {
    const spoken = mockSpeechSynthesis();

    const uiBtn = Button('Inicio', { voiceHover: 'Home' });
    const getGreeting = vi.fn(() => 'Cheerio!');
    const parrotBtn = SpeakButton('🦜', { english: getGreeting, hoverText: 'Hello!' });
    document.body.append(uiBtn, parrotBtn);

    uiBtn.dispatchEvent(new MouseEvent('pointerenter', { bubbles: false }));
    vi.advanceTimersByTime(400);
    expect(document.querySelector('.voice-bubble')).toBeNull();
    expect(spoken).toEqual([]);

    parrotBtn.dispatchEvent(new MouseEvent('pointerenter', { bubbles: false }));
    vi.advanceTimersByTime(600);
    expect(getGreeting).not.toHaveBeenCalled();
    expect(document.querySelector('.voice-bubble')).toBeNull();
    expect(spoken).toEqual(['Hello!']);

    parrotBtn.click();
    expect(getGreeting).toHaveBeenCalledTimes(1);
    expect(spoken).toEqual(['Hello!', 'Cheerio!']);
  });

  it('cycles varied parrot greetings and resets cleanly', () => {
    const first = nextParrotGreeting();
    const second = nextParrotGreeting();
    expect(first).toBe("Hello! Let's play!");
    expect(second).not.toBe(first);
    resetParrotGreeting();
    expect(nextParrotGreeting()).toBe("Hello! Let's play!");
  });

  it('evicts the least-recently-used topics when topicMemory exceeds its cap', () => {
    for (let i = 0; i < 260; i++) {
      recordSpoken(`topic-${i}`, 'click', 1000 + i);
    }
    expect(getTopicExposure('topic-0')).toBe(0);
    expect(getTopicExposure('topic-259')).toBe(1);
  });
});
