import { beforeEach, describe, expect, it, vi } from 'vitest';
import { balancePage } from '../games/balance/balance';
import { PAINT_ZONES } from '../games/colors/chameleonSvg';
import { colorsPage } from '../games/colors/colors';
import { compassPage } from '../games/compass/compass';
import { detectivePage } from '../games/detective/detective';
import { gardenPage } from '../games/garden/garden';
import { marketPage } from '../games/market/market';
import { melodyPage } from '../games/melody/melody';
import { mosaicPage } from '../games/mosaic/mosaic';
import { recipePage } from '../games/recipe/recipe';
import { starsPage } from '../games/stars/stars';
import { stationPage } from '../games/station/station';
import { wordsPage } from '../games/words/words';
import { completeGameRound, loadBreakState, resetBreakState, startPlayBreak } from '../shared/playBreak';
import { resetParrotGreeting, resetSpeechSession } from '../shared/speechDirector';
import { clearProgress, loadProgress, updateProgress } from '../shared/storage';
import { stopSpeech } from '../shared/voice';
import { Button, SpeakButton } from '../ui/components';
import { EndCard } from '../ui/gameShell';
import { landingPage } from './landing';
import type { Page } from './types';

describe('pages smoke & Spanish UI rendering', () => {
  beforeEach(() => {
    localStorage.clear();
    clearProgress();
    resetBreakState();
    stopSpeech();
    resetSpeechSession();
    resetParrotGreeting();
    document.body.innerHTML = '';
  });

  const pages: [string, Page][] = [
    ['landing', landingPage],
    ['market', marketPage],
    ['compass', compassPage],
    ['colors', colorsPage],
    ['recipe', recipePage],
    ['station', stationPage],
    ['detective', detectivePage],
    ['words', wordsPage],
    ['garden', gardenPage],
    ['melody', melodyPage],
    ['balance', balancePage],
    ['stars', starsPage],
    ['mosaic', mosaicPage],
  ];

  it.each(pages)('renders %s in Spanish and cleans up cleanly', (_name, page) => {
    const root = document.createElement('main');
    document.body.append(root);
    const cleanup = page({ root, refresh: () => {} });
    expect(root.textContent?.length).toBeGreaterThan(20);
    if (typeof cleanup === 'function') cleanup();
  });

  it('forwards onClick on link buttons', () => {
    const onClick = vi.fn();
    const link = Button('▶ Jugar', { href: '#/market', onClick });
    document.body.append(link);
    expect(link.tagName).toBe('A');
    link.click();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('labels shared reward emojis per shelf on the landing page', () => {
    updateProgress((p) => {
      p.colors.colours = ['🌲', '🌸'];
      p.station.stamps = ['🌲'];
      p.garden.flowers = ['🌸'];
    });
    const root = document.createElement('main');
    document.body.append(root);
    landingPage({ root, refresh: () => {} });

    const shelfLabels = (heading: string) => {
      const row = [...root.querySelectorAll('.shelf-row')].find((el) => el.querySelector('h3')?.textContent === heading);
      return [...(row?.querySelectorAll('.badge-chip') ?? [])].map((el) => el.getAttribute('aria-label'));
    };

    expect(shelfLabels('Colores del camaleón')).toEqual(['🌲 (dark green)', '🌸 (pink)']);
    expect(shelfLabels('Sellos de tren')).toEqual(['🌲 (the forest)']);
    expect(shelfLabels('Flores del jardín')).toEqual(['🌸 (cherry blossom)']);

    const colorsRow = [...root.querySelectorAll('.shelf-row')].find((el) => el.querySelector('h3')?.textContent === 'Colores del camaleón');
    expect(colorsRow?.querySelector('.shelf-row__count')?.textContent).toBe('2/16');
  });

  it('lets Enter activate controls instead of checking the word in Word Workshop', () => {
    const root = document.createElement('main');
    document.body.append(root);
    const cleanup = wordsPage({ root, refresh: () => {} });

    expect(root.textContent).toContain('🇪🇸');
    expect(root.textContent).toContain('inglés');

    const emptySlots = () => root.querySelectorAll('.letter-slot--empty').length;
    while (emptySlots() > 0) {
      const tile = root.querySelector<HTMLButtonElement>('.letter-rack .letter-tile:not(:disabled)');
      expect(tile).not.toBeNull();
      tile!.click();
    }

    const messageText = () => root.querySelector('[data-live="message"]')?.textContent?.trim() ?? '';

    const picBtn = root.querySelector<HTMLButtonElement>('.word-picture-btn')!;
    const picEnter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    picBtn.dispatchEvent(picEnter);
    expect(picEnter.defaultPrevented).toBe(false);
    expect(messageText()).toBe('');

    expect(root.querySelector('[data-focus="listen-en"]')).toBeNull();

    const bubble = root.querySelector<HTMLElement>('.bubble--interactive')!;
    const bubbleEnter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    bubble.dispatchEvent(bubbleEnter);
    expect(bubbleEnter.defaultPrevented).toBe(true);
    expect(messageText()).toBe('');

    const bodyEnter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    document.body.dispatchEvent(bodyEnter);
    expect(bodyEnter.defaultPrevented).toBe(true);
    expect(messageText().length).toBeGreaterThan(0);

    if (typeof cleanup === 'function') cleanup();
  });

  it('does not show popup bubbles on landing game cards or Jugar buttons, while speaking game titles', () => {
    vi.useFakeTimers();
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
    try {
      const root = document.createElement('main');
      document.body.append(root);
      const cleanup = landingPage({ root, refresh: () => {} });

      const firstCard = root.querySelector<HTMLElement>('.game-card')!;
      firstCard.dispatchEvent(new MouseEvent('pointerenter', { bubbles: false }));
      vi.advanceTimersByTime(320);
      expect(speak).toHaveBeenCalledTimes(1);
      expect((speak.mock.calls[0][0] as MockUtterance).text).toBe('Market Quest');
      expect(document.querySelector('.voice-bubble')).toBeNull();

      const playLink = firstCard.querySelector<HTMLAnchorElement>('a.btn')!;
      playLink.dispatchEvent(new MouseEvent('pointerenter', { bubbles: false }));
      vi.advanceTimersByTime(400);
      expect(document.querySelector('.voice-bubble')).toBeNull();

      if (typeof cleanup === 'function') cleanup();
    } finally {
      delete (window as unknown as Record<string, unknown>).speechSynthesis;
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it('shows no standalone Escuchar en inglés button and triggers English voice on bubble hover', () => {
    vi.useFakeTimers();
    try {
      for (const page of [marketPage, compassPage, colorsPage, recipePage, stationPage, detectivePage, wordsPage, gardenPage, melodyPage, balancePage, starsPage, mosaicPage]) {
        const root = document.createElement('main');
        document.body.append(root);
        const cleanup = page({ root, refresh: () => {} });
        expect(root.querySelector('[data-focus="listen-en"]')).toBeNull();
        expect(root.textContent).not.toContain('Escuchar en inglés');
        if (typeof cleanup === 'function') cleanup();
        root.remove();
      }

      const detRoot = document.createElement('main');
      document.body.append(detRoot);
      detectivePage({ root: detRoot, refresh: () => {} });
      const topBubble = detRoot.querySelector<HTMLElement>('.bubble--interactive')!;
      expect(topBubble.textContent).not.toContain('Pistas:');
      expect(detRoot.querySelectorAll('.clue-list .clue-btn').length).toBeGreaterThanOrEqual(2);

      topBubble.dispatchEvent(new MouseEvent('pointerenter', { bubbles: false }));
      vi.advanceTimersByTime(500);
      const voiceBubble = document.querySelector<HTMLElement>('.voice-bubble');
      expect(voiceBubble?.hidden).toBe(false);

      // Compass Island clue shows inline audio cue and speaks English on 450ms hover
      stopSpeech();
      resetSpeechSession();
      const compRoot = document.createElement('main');
      document.body.append(compRoot);
      const cleanupComp = compassPage({ root: compRoot, refresh: () => {} });
      const compassClue = compRoot.querySelector<HTMLElement>('.clue-btn--with-audio')!;
      expect(compassClue.querySelector('.bubble__audio')?.textContent).toBe('🔊');
      compassClue.dispatchEvent(new MouseEvent('pointerenter', { bubbles: false }));
      vi.advanceTimersByTime(460);
      expect(document.querySelector<HTMLElement>('.voice-bubble')?.hidden).toBe(false);
      if (typeof cleanupComp === 'function') cleanupComp();
    } finally {
      vi.useRealTimers();
    }
  });

  it('renders interactive SVG chameleon with mixing slots and brush painting in Color Chameleon', () => {
    const root = document.createElement('main');
    document.body.append(root);
    colorsPage({ root, refresh: () => {} });

    expect(root.querySelector('.chameleon-svg')).not.toBeNull();
    expect(root.querySelector('.mix-recipe')).not.toBeNull();
    const firstPot = root.querySelector<HTMLButtonElement>('[data-focus="pot-red"]')!;
    firstPot.click();
    expect(root.querySelector('.chameleon-canvas--ready')).not.toBeNull();
    expect(root.querySelector('.mix-result--ready')).not.toBeNull();

    // Pressing Enter on the canvas applies the mixed paint to the chameleon
    const canvas = root.querySelector<HTMLElement>('[data-focus="chameleon-canvas"]')!;
    canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(root.querySelector('[data-live="message"]')?.textContent?.length).toBeGreaterThan(5);

    const resetOrAdvance = () => {
      const nextBtn = root.querySelector<HTMLButtonElement>('[data-focus="next-chameleon"]');
      if (nextBtn) {
        nextBtn.click();
        return;
      }
      const emptyBtn = root.querySelector<HTMLButtonElement>('[data-focus="empty"]');
      if (emptyBtn && !emptyBtn.disabled) emptyBtn.click();
    };

    // Clear bowl or advance to next chameleon, then verify touch tap-jitter still paints cleanly
    resetOrAdvance();
    root.querySelector<HTMLButtonElement>('[data-focus="pot-blue"]')!.click();
    const paintCanvas = root.querySelector<HTMLElement>('[data-focus="chameleon-canvas"]')!;
    const paintSvg = paintCanvas.querySelector<SVGSVGElement>('.chameleon-svg')!;
    vi.spyOn(paintSvg, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, right: 260, bottom: 200, width: 260, height: 200, x: 0, y: 0, toJSON: () => ({}),
    });
    const ptr = (type: string, x: number, y: number, pointerType = 'mouse', pointerId = 1) =>
      Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }), {
        pointerType,
        pointerId,
      });

    // Touch tap with slight sub-7px jitter keeps floating brush hidden and tap-paints on pointerup (not pointerdown)
    const beforePaintMsg = root.querySelector('[data-live="message"]')?.textContent;
    paintCanvas.dispatchEvent(ptr('pointerdown', 130, 100, 'touch', 2));
    expect(paintCanvas.isConnected).toBe(true);
    expect(root.querySelector('[data-live="message"]')?.textContent).toBe(beforePaintMsg);
    expect(paintSvg.querySelector('[data-role="brush-cursor"]')?.getAttribute('opacity')).toBe('0');
    for (let i = 0; i < 4; i++) {
      paintCanvas.dispatchEvent(ptr('pointermove', 133, 102, 'touch', 2));
    }
    paintCanvas.dispatchEvent(ptr('pointerup', 133, 102, 'touch', 2));
    expect(root.querySelector('[data-live="message"]')?.textContent).not.toBe(beforePaintMsg);
    expect(root.querySelector('[data-live="message"]')?.textContent).toContain('azul');

    // Dragging brush across zones appends SVG mask strokes and paints on completion (even after >160 background dabs)
    resetOrAdvance();
    root.querySelector<HTMLButtonElement>('[data-focus="pot-yellow"]')!.click();
    const dragCanvas = root.querySelector<HTMLElement>('[data-focus="chameleon-canvas"]')!;
    const dragSvg = dragCanvas.querySelector<SVGSVGElement>('.chameleon-svg')!;
    vi.spyOn(dragSvg, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, right: 260, bottom: 200, width: 260, height: 200, x: 0, y: 0, toJSON: () => ({}),
    });
    // Doodle 170 dabs in corner outside the chameleon zones, then drag across PAINT_ZONES
    dragCanvas.dispatchEvent(ptr('pointerdown', 5, 5));
    for (let i = 0; i < 170; i++) {
      dragCanvas.dispatchEvent(ptr('pointermove', i % 2 === 0 ? 5 : 20, 5));
    }
    expect(dragSvg.querySelector('.chameleon-mask-strokes')?.children.length).toBeLessThanOrEqual(160);
    expect(dragCanvas.isConnected).toBe(true);
    dragCanvas.dispatchEvent(ptr('pointerup', 20, 5));

    dragCanvas.dispatchEvent(ptr('pointerdown', PAINT_ZONES[0].x, PAINT_ZONES[0].y));
    expect(dragSvg.querySelector('[data-role="brush-cursor"]')?.getAttribute('opacity')).toBe('1');
    for (const pt of PAINT_ZONES.slice(1)) {
      dragCanvas.dispatchEvent(ptr('pointermove', pt.x, pt.y));
    }
    dragCanvas.dispatchEvent(ptr('pointerup', PAINT_ZONES[PAINT_ZONES.length - 1].x, PAINT_ZONES[PAINT_ZONES.length - 1].y));
    expect(root.querySelector('[data-live="message"]')?.textContent).toContain('amarillo');
  });

  it('renders draggable SVG clock hands without the old button grid and handles aligned hands at 12:00/6:00', () => {
    const root = document.createElement('main');
    document.body.append(root);
    stationPage({ root, refresh: () => {} });

    expect(root.querySelector('.clock-controls')).toBeNull();
    const hourKnob = root.querySelector<SVGCircleElement>('.clock-knob--hour')!;
    const minKnob = root.querySelector<SVGCircleElement>('.clock-knob--minute')!;
    expect(hourKnob).not.toBeNull();
    expect(minKnob).not.toBeNull();

    // Hour hand group renders after minute hand group so hour knob is never obscured when aligned at 12:00/6:00
    const handGroups = Array.from(root.querySelectorAll('.clock-hand-group')).map((el) => el.getAttribute('data-hand'));
    expect(handGroups).toEqual(['minute', 'hour']);

    const clockSvg = root.querySelector<SVGSVGElement>('.clock-svg')!;
    vi.spyOn(clockSvg, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, right: 240, bottom: 240, width: 240, height: 240, x: 0, y: 0, toJSON: () => ({}),
    });
    const ptr = (type: string, x: number, y: number, pointerId = 1) =>
      Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }), {
        pointerType: 'mouse',
        pointerId,
      });

    // Grab the aligned red hour knob directly and drag to 3 o'clock (right side: 200, 120)
    const hx = Number(hourKnob.getAttribute('cx'));
    const hy = Number(hourKnob.getAttribute('cy'));
    hourKnob.dispatchEvent(ptr('pointerdown', hx, hy));
    clockSvg.dispatchEvent(ptr('pointermove', 200, 120));
    clockSvg.dispatchEvent(ptr('pointerup', 200, 120));
    expect(root.querySelector<HTMLElement>('[data-focus="station-clock"]')?.getAttribute('aria-label')).toContain('3:00');

    // Grab the yellow minute knob and drag to 15 minutes (right side: 200, 120)
    const mx = Number(minKnob.getAttribute('cx'));
    const my = Number(minKnob.getAttribute('cy'));
    minKnob.dispatchEvent(ptr('pointerdown', mx, my));
    clockSvg.dispatchEvent(ptr('pointermove', 200, 120));
    clockSvg.dispatchEvent(ptr('pointerup', 200, 120));
    expect(root.querySelector<HTMLElement>('[data-focus="station-clock"]')?.getAttribute('aria-label')).toContain('3:15');

    const clockWrap = root.querySelector<HTMLElement>('[data-focus="station-clock"]')!;
    const before = clockWrap.getAttribute('aria-label');
    clockWrap.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    const after = root.querySelector<HTMLElement>('[data-focus="station-clock"]')?.getAttribute('aria-label');
    expect(after).not.toBe(before);
    expect(after).toContain('3:20');
  });

  it('erases both saved progress and play-break state on the landing page', () => {
    resetBreakState();
    updateProgress((p) => { p.market.served = 3; p.market.stickers = ['🍎']; });
    completeGameRound();
    completeGameRound();
    startPlayBreak();

    const root = document.createElement('main');
    document.body.append(root);
    const refresh = vi.fn();
    landingPage({ root, refresh });

    root.querySelector<HTMLButtonElement>('[data-focus="erase-btn"]')?.click();
    root.querySelector<HTMLButtonElement>('[data-focus="confirm-erase"]')?.click();

    expect(loadProgress().market.served).toBe(0);
    expect(loadBreakState()).toEqual({ roundsSinceBreak: 0, totalBreaks: 0, resting: false });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('generates and restores an album code from the Mi código panel on the landing page', () => {
    updateProgress((p) => {
      p.market.stickers = ['🍎'];
      p.compass.treasures = ['👑', '💎'];
    });
    const root = document.createElement('main');
    document.body.append(root);
    landingPage({ root, refresh: () => {} });

    root.querySelector<HTMLButtonElement>('[data-focus="code-toggle"]')?.click();
    const codeText = root.querySelector('.code-box__value')?.textContent?.trim() ?? '';
    expect(codeText.startsWith('LP1-')).toBe(true);

    clearProgress();
    root.innerHTML = '';
    landingPage({ root, refresh: () => {} });
    root.querySelector<HTMLButtonElement>('[data-focus="code-toggle"]')?.click();

    const input = root.querySelector<HTMLInputElement>('[data-focus="code-input"]')!;
    input.value = codeText;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    root.querySelector<HTMLFormElement>('.code-box__form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

    expect(loadProgress().market.stickers).toEqual(['🍎']);
    expect(loadProgress().compass.treasures).toEqual(['💎', '👑']);
    expect(root.querySelector('[data-live="code-status"]')?.textContent).toContain('¡Álbum cargado!');
  });

  it('handles clipboard success/failure honestly and preserves live code-status region', async () => {
    updateProgress((p) => { p.market.stickers = ['🍎']; });
    const root = document.createElement('main');
    document.body.append(root);
    landingPage({ root, refresh: () => {} });

    root.querySelector<HTMLButtonElement>('[data-focus="code-toggle"]')?.click();
    const statusRegion = root.querySelector('[data-live="code-status"]');
    expect(statusRegion).not.toBeNull();

    // Submitting empty keeps the same live region element and populates an error
    root.querySelector<HTMLFormElement>('.code-box__form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(root.querySelector('[data-live="code-status"]')).toBe(statusRegion);
    expect(statusRegion?.textContent).toContain('Escribe un código');

    // Clipboard failure/unavailability does not falsely report Copied!
    const origClipboard = navigator.clipboard;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    try {
      root.querySelector<HTMLButtonElement>('[data-focus="copy-code"]')?.click();
      expect(root.querySelector('[data-focus="copy-code"]')?.textContent).not.toContain('¡Copiado!');
      expect(root.querySelector('[data-live="copy-status"]')?.textContent).toContain('Ctrl+C');

      // Clipboard success updates to Copied!
      const writeText = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
      root.querySelector<HTMLButtonElement>('[data-focus="copy-code"]')?.click();
      await Promise.resolve();
      await Promise.resolve();
      expect(writeText).toHaveBeenCalledTimes(1);
      expect(root.querySelector('[data-focus="copy-code"]')?.textContent).toContain('¡Copiado!');
      expect(root.querySelector('[data-live="copy-status"]')?.textContent).toBe('');
    } finally {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: origClipboard });
    }
  });

  it('clears sticker celebration class cleanly and skips it when reduced motion is enabled', () => {
    vi.useFakeTimers();
    const originalMatchMedia = window.matchMedia;
    try {
      updateProgress((p) => { p.market.stickers = ['🍎']; });
      const root = document.createElement('main');
      document.body.append(root);
      const cleanup = landingPage({ root, refresh: () => {} });

      const chip = root.querySelector<HTMLButtonElement>('.badge-chip')!;
      chip.click();
      expect(chip.classList.contains('badge-chip--celebrate')).toBe(true);
      vi.advanceTimersByTime(600);
      expect(chip.classList.contains('badge-chip--celebrate')).toBe(false);
      if (typeof cleanup === 'function') cleanup();

      window.matchMedia = vi.fn().mockImplementation((query: string) => ({
        matches: query.includes('prefers-reduced-motion'),
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }));
      const root2 = document.createElement('main');
      document.body.append(root2);
      const cleanup2 = landingPage({ root: root2, refresh: () => {} });
      const chip2 = root2.querySelector<HTMLButtonElement>('.badge-chip')!;
      chip2.click();
      expect(chip2.classList.contains('badge-chip--celebrate')).toBe(false);
      if (typeof cleanup2 === 'function') cleanup2();
    } finally {
      window.matchMedia = originalMatchMedia;
      vi.useRealTimers();
    }
  });

  it('shows a speech bubble when clicking a SpeakButton without TTS, and uses audio-only when TTS is active', () => {
    const btn = SpeakButton('🍎', { english: 'apple', ariaLabel: 'apple' });
    document.body.append(btn);
    btn.click();
    const bubble = document.querySelector<HTMLElement>('.voice-bubble');
    expect(bubble?.hidden).toBe(false);
    expect(bubble?.textContent).toContain('apple');

    // With speechSynthesis available and sound on, voice plays without popping up a bubble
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
      constructor(t: string) { this.text = t; }
    }
    vi.stubGlobal('SpeechSynthesisUtterance', MockUtterance);
    try {
      stopSpeech();
      resetSpeechSession();
      btn.click();
      expect(speak).toHaveBeenCalledTimes(1);
      expect(document.querySelector<HTMLElement>('.voice-bubble')?.hidden).toBe(true);
    } finally {
      vi.unstubAllGlobals();
      delete (window as unknown as { speechSynthesis?: unknown }).speechSynthesis;
    }
  });

  it('renders Recipe Lab with a realistic measured liquid readout, 6-item pantry, and clean empty cancellation', () => {
    vi.useFakeTimers();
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
    try {
      const root = document.createElement('main');
      document.body.append(root);
      recipePage({ root, refresh: () => {} });

      const readout = root.querySelector('.jug-readout')?.textContent ?? '';
      expect(readout).toMatch(/0 tazas de /);
      expect(readout).not.toContain('taza(s)');
      expect(root.querySelector('.jug-controls__title')?.textContent).toMatch(/Medir /);
      expect(root.querySelectorAll('.ing-btn')).toHaveLength(6);

      // Pouring a scoop then immediately clicking Vaciar cancels the stale coalesced speech
      root.querySelector<HTMLButtonElement>('[data-focus="scoop-2"]')?.click();
      expect(root.querySelector('.jug-readout')?.textContent).toContain('½ taza de ');
      root.querySelector<HTMLButtonElement>('[data-focus="empty-jug"]')?.click();
      vi.advanceTimersByTime(500);
      expect(speak).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      delete (window as unknown as { speechSynthesis?: unknown }).speechSynthesis;
      vi.useRealTimers();
    }
  });

  it('animates landing icons subtly one at a time and cleans up timers', () => {
    vi.useFakeTimers();
    try {
      const root = document.createElement('main');
      document.body.append(root);
      const cleanup = landingPage({ root, refresh: () => {} });

      const icons = root.querySelectorAll<HTMLElement>('[data-motion]');
      expect(icons.length).toBe(40);
      expect(root.querySelectorAll('.is-alive').length).toBe(0);

      vi.advanceTimersByTime(800);
      expect(root.querySelectorAll('.is-alive').length).toBe(1);

      vi.advanceTimersByTime(3000);
      expect(root.querySelectorAll('.is-alive').length).toBeLessThanOrEqual(2);

      if (typeof cleanup === 'function') cleanup();
      // Cleanup clears active .is-alive classes and prevents further ambient animations
      expect(root.querySelectorAll('.is-alive').length).toBe(0);
      vi.advanceTimersByTime(10000);
      expect(root.querySelectorAll('.is-alive').length).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('ripples a game card on hover/focus, clears on animationend, and skips when reduced motion is enabled', () => {
    vi.useFakeTimers();
    try {
      const root = document.createElement('main');
      document.body.append(root);
      const cleanup = landingPage({ root, refresh: () => {} });

      const firstCard = root.querySelector<HTMLElement>('.game-card')!;
      const cardIcons = Array.from(firstCard.querySelectorAll<HTMLElement>('[data-motion]'));
      expect(cardIcons.length).toBe(3);

      // Hovering inside the card ripples its 3 icons in a staggered wave
      firstCard.dispatchEvent(new Event('pointerover', { bubbles: true }));
      expect(cardIcons.map((el) => el.classList.contains('is-alive'))).toEqual([true, false, false]);

      // Child-to-child pointerover inside the same card does not cancel/restart the wave
      const cardHeading = firstCard.querySelector('h2')!;
      cardHeading.dispatchEvent(new MouseEvent('pointerover', { bubbles: true, relatedTarget: firstCard }));

      vi.advanceTimersByTime(140);
      expect(cardIcons.map((el) => el.classList.contains('is-alive'))).toEqual([true, true, false]);

      // animationend clears .is-alive promptly before fallback timeout
      cardIcons[0].dispatchEvent(new Event('animationend'));
      expect(cardIcons[0].classList.contains('is-alive')).toBe(false);

      // cleanup cancels pending staggered wave timers (icon 2 at 280ms) and beat timers (700ms)
      if (typeof cleanup === 'function') cleanup();
      vi.advanceTimersByTime(1000);
      expect(root.querySelectorAll('.is-alive').length).toBe(0);

      // Keyboard focusin on a card link ripples that card's icons, and survives redraws
      const root2 = document.createElement('main');
      document.body.append(root2);
      const cleanup2 = landingPage({ root: root2, refresh: () => {} });
      root2.querySelector<HTMLButtonElement>('[data-focus="erase-btn"]')?.click();
      const secondCard = root2.querySelectorAll<HTMLElement>('.game-card')[1]!;
      const secondLink = secondCard.querySelector<HTMLAnchorElement>('a.btn')!;
      secondLink.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      expect(secondCard.querySelector('[data-motion]')?.classList.contains('is-alive')).toBe(true);
      if (typeof cleanup2 === 'function') cleanup2();

      // prefers-reduced-motion disables choreography altogether
      const originalMatchMedia = window.matchMedia;
      window.matchMedia = vi.fn().mockImplementation((query: string) => ({
        matches: query.includes('prefers-reduced-motion'),
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }));
      try {
        const reducedRoot = document.createElement('main');
        document.body.append(reducedRoot);
        const reducedCleanup = landingPage({ root: reducedRoot, refresh: () => {} });
        reducedRoot.querySelector('.game-card')!.dispatchEvent(new Event('pointerover', { bubbles: true }));
        vi.advanceTimersByTime(5000);
        expect(reducedRoot.querySelectorAll('.is-alive').length).toBe(0);
        if (typeof reducedCleanup === 'function') reducedCleanup();
      } finally {
        window.matchMedia = originalMatchMedia;
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('EndCard only dismisses play-break counter when the break nudge is active and moves focus across break toggles', () => {
    const root = document.createElement('main');
    document.body.append(root);
    completeGameRound(); // roundsSinceBreak === 1 (< ROUNDS_BEFORE_BREAK)
    let breakFocus: string | undefined;
    const card1 = EndCard({
      title: 'Ronda 1',
      art: document.createElement('div'),
      body: 'Bien',
      againLabel: 'Otra vez',
      againVoice: 'Play again',
      againFocusKey: 'play-again',
      onAgain: () => {},
      onBreakChange: (nextFocus) => { breakFocus = nextFocus; },
    });
    root.append(card1);
    expect(root.querySelector('.break-nudge')).toBeNull();
    root.querySelector<HTMLButtonElement>('[data-focus="play-again"]')!.click();
    // Must stay 1 so the second round can reach ROUNDS_BEFORE_BREAK (2)
    expect(loadBreakState().roundsSinceBreak).toBe(1);

    // Round 2 triggers the break nudge
    completeGameRound();
    expect(loadBreakState().roundsSinceBreak).toBe(2);
    root.replaceChildren(EndCard({
      title: 'Ronda 2',
      art: document.createElement('div'),
      body: 'Genial',
      againLabel: 'Otra vez',
      againVoice: 'Play again',
      againFocusKey: 'play-again',
      onAgain: () => {},
      onBreakChange: (nextFocus) => { breakFocus = nextFocus; },
    }));
    expect(root.querySelector('.break-nudge')).not.toBeNull();
    root.querySelector<HTMLButtonElement>('[data-focus="take-break"]')!.click();
    expect(loadBreakState().resting).toBe(true);
    expect(breakFocus).toBe('break-done');

    root.replaceChildren(EndCard({
      title: 'Ronda 2',
      art: document.createElement('div'),
      body: 'Genial',
      againLabel: 'Otra vez',
      againVoice: 'Play again',
      againFocusKey: 'play-again',
      onAgain: () => {},
      onBreakChange: (nextFocus) => { breakFocus = nextFocus; },
    }));
    root.querySelector<HTMLButtonElement>('[data-focus="break-done"]')!.click();
    expect(loadBreakState().resting).toBe(false);
    expect(breakFocus).toBe('play-again');

    // Clicking play-again when break nudge IS active resets roundsSinceBreak to 0
    completeGameRound();
    completeGameRound();
    root.replaceChildren(EndCard({
      title: 'Ronda 4',
      art: document.createElement('div'),
      body: 'Genial',
      againLabel: 'Otra vez',
      againVoice: 'Play again',
      againFocusKey: 'play-again',
      onAgain: () => {},
    }));
    root.querySelector<HTMLButtonElement>('[data-focus="play-again"]')!.click();
    expect(loadBreakState().roundsSinceBreak).toBe(0);
  });

  it('recovers Train Station clock drag after lostpointercapture and stays quiet on pointercancel', () => {
    const speak = vi.fn();
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: { speaking: false, pending: false, speak, cancel: vi.fn(), getVoices: () => [] },
    });
    class MockUtterance {
      text: string;
      constructor(t: string) { this.text = t; }
    }
    vi.stubGlobal('SpeechSynthesisUtterance', MockUtterance);
    try {
      const root = document.createElement('main');
      document.body.append(root);
      stationPage({ root, refresh: () => {} });

      const clockSvg = root.querySelector<SVGSVGElement>('.clock-svg')!;
      const wrap = root.querySelector<HTMLElement>('[data-focus="station-clock"]')!;
      const hourKnob = root.querySelector<SVGCircleElement>('.clock-knob--hour')!;
      vi.spyOn(clockSvg, 'getBoundingClientRect').mockReturnValue({
        left: 0, top: 0, right: 240, bottom: 240, width: 240, height: 240, x: 0, y: 0, toJSON: () => ({}),
      });
      const ptr = (type: string, x: number, y: number, pointerId = 1) =>
        Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }), {
          pointerType: 'mouse',
          pointerId,
        });

      const hx = Number(hourKnob.getAttribute('cx'));
      const hy = Number(hourKnob.getAttribute('cy'));
      hourKnob.dispatchEvent(ptr('pointerdown', hx, hy, 1));
      expect(wrap.classList.contains('clock-wrap--dragging')).toBe(true);
      clockSvg.dispatchEvent(ptr('lostpointercapture', hx, hy, 1));
      expect(wrap.classList.contains('clock-wrap--dragging')).toBe(false);
      expect(speak).not.toHaveBeenCalled();

      // pointercancel also aborts cleanly without speaking
      hourKnob.dispatchEvent(ptr('pointerdown', hx, hy, 2));
      clockSvg.dispatchEvent(ptr('pointercancel', hx, hy, 2));
      expect(wrap.classList.contains('clock-wrap--dragging')).toBe(false);
      expect(speak).not.toHaveBeenCalled();

      // Subsequent drag with a new pointerId works cleanly
      hourKnob.dispatchEvent(ptr('pointerdown', hx, hy, 3));
      clockSvg.dispatchEvent(ptr('pointermove', 200, 120, 3));
      clockSvg.dispatchEvent(ptr('pointerup', 200, 120, 3));
      expect(wrap.getAttribute('aria-label')).toContain('3:00');

      // Alt+ArrowLeft shortcut is not swallowed by clock onkeydown
      const altKey = new KeyboardEvent('keydown', { key: 'ArrowLeft', altKey: true, bubbles: true, cancelable: true });
      wrap.dispatchEvent(altKey);
      expect(altKey.defaultPrevented).toBe(false);
    } finally {
      delete (window as unknown as Record<string, unknown>).speechSynthesis;
      vi.unstubAllGlobals();
    }
  });

  it('cancels pending coalesced ingredient speech in Recipe Lab when removing within 420ms without cancelling jug speech', () => {
    vi.useFakeTimers();
    const speak = vi.fn();
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: { speaking: false, pending: false, speak, cancel: vi.fn(), getVoices: () => [] },
    });
    class MockUtterance {
      text: string;
      constructor(t: string) { this.text = t; }
    }
    vi.stubGlobal('SpeechSynthesisUtterance', MockUtterance);
    try {
      const root = document.createElement('main');
      document.body.append(root);
      recipePage({ root, refresh: () => {} });

      const firstIng = root.querySelector<HTMLButtonElement>('[data-focus^="ing-"]')!;
      const focusKey = firstIng.dataset.focus!;
      firstIng.click();
      vi.advanceTimersByTime(150);
      root.querySelector<HTMLButtonElement>(`[data-focus="${focusKey}"]`)!.click();
      vi.advanceTimersByTime(500);
      expect(speak).not.toHaveBeenCalled();

      // Removing an ingredient does not cancel an active coalesced jug measurement
      root.querySelector<HTMLButtonElement>(`[data-focus="${focusKey}"]`)!.click();
      root.querySelector<HTMLButtonElement>('[data-focus^="scoop-"]')!.click();
      vi.advanceTimersByTime(150);
      root.querySelector<HTMLButtonElement>(`[data-focus="${focusKey}"]`)!.click();
      vi.advanceTimersByTime(500);
      expect(speak).toHaveBeenCalledTimes(1);
    } finally {
      delete (window as unknown as Record<string, unknown>).speechSynthesis;
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it('sets spellcheck="false", disclosure ARIA, and guards against stale async clipboard resolves on landing', async () => {
    updateProgress((p) => { p.market.stickers = ['🍎']; });
    const root = document.createElement('main');
    document.body.append(root);
    const cleanup = landingPage({ root, refresh: () => {} });

    const origDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    let resolveCopy!: () => void;
    const writeText = vi.fn(() => new Promise<void>((res) => { resolveCopy = res; }));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    try {
      const toggleBtn = root.querySelector<HTMLButtonElement>('[data-focus="code-toggle"]')!;
      expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
      expect(toggleBtn.getAttribute('aria-controls')).toBeNull();
      toggleBtn.click();

      const openToggle = root.querySelector<HTMLButtonElement>('[data-focus="code-toggle"]')!;
      expect(openToggle.getAttribute('aria-expanded')).toBe('true');
      expect(openToggle.getAttribute('aria-controls')).toBe('album-code-panel');
      const input = root.querySelector<HTMLInputElement>('#album-code-input')!;
      expect(input.getAttribute('spellcheck')).toBe('false');

      // Start copying code A, then close and reopen the panel before writeText resolves
      root.querySelector<HTMLButtonElement>('[data-focus="copy-code"]')!.click();
      expect(writeText).toHaveBeenCalledTimes(1);
      openToggle.click(); // close
      root.querySelector<HTMLButtonElement>('[data-focus="code-toggle"]')!.click(); // reopen
      resolveCopy();
      await Promise.resolve();
      await Promise.resolve();
      expect(root.querySelector('[data-focus="copy-code"]')?.textContent).not.toContain('¡Copiado!');
    } finally {
      if (origDescriptor) Object.defineProperty(navigator, 'clipboard', origDescriptor);
      else delete (navigator as unknown as Record<string, unknown>).clipboard;
      if (typeof cleanup === 'function') cleanup();
    }
  });

  it('updates Detective rule-out button aria-label cleanly without conflicting aria-pressed', () => {
    const detRoot = document.createElement('main');
    document.body.append(detRoot);
    detectivePage({ root: detRoot, refresh: () => {} });
    const clearBtn = detRoot.querySelector<HTMLButtonElement>('[data-focus^="clear-"]')!;
    const key = clearBtn.dataset.focus!;
    expect(clearBtn.getAttribute('aria-label')).toContain('Descartar');
    expect(clearBtn.getAttribute('aria-pressed')).toBeNull();
    clearBtn.click();
    const afterBtn = detRoot.querySelector<HTMLButtonElement>(`[data-focus="${key}"]`)!;
    expect(afterBtn.getAttribute('aria-label')).toContain('Volver');
    expect(afterBtn.getAttribute('aria-pressed')).toBeNull();
  });

  it('ignores repeated keydown events in Compass Island while handling fresh directional keypresses', () => {
    const compRoot = document.createElement('main');
    document.body.append(compRoot);
    const cleanup = compassPage({ root: compRoot, refresh: () => {} });
    try {
      // Pick a guaranteed-open adjacent direction from rendered cell-* buttons
      const openCell = compRoot.querySelector<HTMLButtonElement>('[data-focus^="cell-"]')!;
      const label = openCell.getAttribute('aria-label') ?? '';
      const keyForCell = label.startsWith('norte') ? 'ArrowUp'
        : label.startsWith('sur') ? 'ArrowDown'
        : label.startsWith('este') ? 'ArrowRight'
        : 'ArrowLeft';

      const beforeLabel = compRoot.querySelector('[role="region"]')?.getAttribute('aria-label');
      const repeatEvt = new KeyboardEvent('keydown', { key: keyForCell, repeat: true, bubbles: true, cancelable: true });
      document.dispatchEvent(repeatEvt);
      expect(repeatEvt.defaultPrevented).toBe(false);
      expect(compRoot.querySelector('[role="region"]')?.getAttribute('aria-label')).toBe(beforeLabel);

      const moveEvt = new KeyboardEvent('keydown', { key: keyForCell, repeat: false, bubbles: true, cancelable: true });
      document.dispatchEvent(moveEvt);
      expect(moveEvt.defaultPrevented).toBe(true);
      expect(compRoot.querySelector('[role="region"]')?.getAttribute('aria-label')).not.toBe(beforeLabel);
    } finally {
      if (typeof cleanup === 'function') cleanup();
    }
  });

  it('supports rotation (R without hijacking Ctrl+R) and blueprint-cell placement in Mosaic Patio', () => {
    const root = document.createElement('main');
    document.body.append(root);
    const cleanup = mosaicPage({ root, refresh: () => {} });
    try {
      const ctrlR = new KeyboardEvent('keydown', { key: 'r', ctrlKey: true, bubbles: true, cancelable: true });
      document.dispatchEvent(ctrlR);
      expect(ctrlR.defaultPrevented).toBe(false);

      const selectedBefore = root.querySelector<HTMLButtonElement>('.mosaic-piece-btn--selected')!;
      expect(selectedBefore.getAttribute('aria-label')).toContain('0 grados');

      const plainR = new KeyboardEvent('keydown', { key: 'r', bubbles: true, cancelable: true });
      document.dispatchEvent(plainR);
      expect(plainR.defaultPrevented).toBe(true);
      expect(root.querySelector<HTMLButtonElement>('.mosaic-piece-btn--selected')?.getAttribute('aria-label')).toContain('90 grados');

      // Rotate back to 0° (3 more presses) and place on a valid blueprint cell
      for (let i = 0; i < 3; i++) {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true, cancelable: true }));
      }
      const openCells = Array.from(root.querySelectorAll<HTMLButtonElement>('.mosaic-cell--open'));
      expect(openCells.length).toBeGreaterThanOrEqual(6);
      let placed = false;
      for (const btn of openCells) {
        btn.click();
        if (root.querySelectorAll('.mosaic-cell--filled').length > 0) {
          placed = true;
          break;
        }
      }
      expect(placed).toBe(true);
    } finally {
      if (typeof cleanup === 'function') cleanup();
    }
  });

  it('adds and removes weights and enforces the 10-weight limit notice in Balance Workshop', () => {
    const root = document.createElement('main');
    document.body.append(root);
    const cleanup = balancePage({ root, refresh: () => {} });
    try {
      const add1 = () => root.querySelector<HTMLButtonElement>('[data-focus="w-1"]')!;
      for (let i = 0; i < 10; i++) add1().click();
      expect(add1().disabled).toBe(true);
      expect(root.querySelectorAll('.coin-chip')).toHaveLength(10);
      expect(root.querySelector('[data-live="message"]')?.textContent).toContain('10 pesas');

      root.querySelector<HTMLButtonElement>('.coin-chip')!.click();
      expect(root.querySelectorAll('.coin-chip')).toHaveLength(9);
      expect(add1().disabled).toBe(false);
    } finally {
      if (typeof cleanup === 'function') cleanup();
    }
  });

  it('toggles open stars, keeps fixed stars non-pressed, and gives non-mirror Stage 0 feedback in Star Observatory', () => {
    const root = document.createElement('main');
    document.body.append(root);
    const cleanup = starsPage({ root, refresh: () => {} });
    try {
      const fixedBtn = root.querySelector<HTMLButtonElement>('.star-node--fixed')!;
      expect(fixedBtn.disabled).toBe(true);
      expect(fixedBtn.getAttribute('aria-pressed')).toBeNull();

      // Click an open star and check
      const openBtn = root.querySelector<HTMLButtonElement>('.star-node:not(.star-node--fixed)')!;
      openBtn.click();
      expect(root.querySelectorAll('.star-node--picked')).toHaveLength(1);
      root.querySelector<HTMLButtonElement>('[data-focus="check-stars"]')!.click();
      const msg = root.querySelector('[data-live="message"]')?.textContent ?? '';
      expect(msg.toLowerCase()).not.toContain('espejo');
    } finally {
      if (typeof cleanup === 'function') cleanup();
    }
  });

  it('cleans up Melody Reef demo playback timers cleanly on unmount', () => {
    vi.useFakeTimers();
    try {
      const root = document.createElement('main');
      document.body.append(root);
      const cleanup = melodyPage({ root, refresh: () => {} });
      expect(root.querySelectorAll('.melody-key')).toHaveLength(5);
      if (typeof cleanup === 'function') cleanup();
      root.replaceChildren();
      // Advancing timers after unmount must not throw or re-render into detached root
      vi.advanceTimersByTime(5000);
      expect(root.childNodes.length).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
