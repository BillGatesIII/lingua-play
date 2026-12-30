import { h } from '../ui/dom';
import { decideSpeech, recordSpoken, type VoiceRole } from './speechDirector';
import { loadProgress } from './storage';

export type { VoiceRole };
export type SpeakMode = 'hover' | 'click' | 'event';
export type SpeechDoneReason = 'end' | 'error' | 'timeout' | 'skipped' | 'preempted';

export interface SpeakOptions {
  anchor?: HTMLElement | null;
  mode?: SpeakMode;
  /** Semantic role controlling whether and how often audio plays. */
  role?: VoiceRole;
  /** Optional custom visual text in the bubble (defaults to `text`). */
  displayText?: string;
  /** Optional topic key for familiarity tracking (defaults to cleaned text). */
  topic?: string;
  /** Show the speech bubble visually without playing TTS audio. */
  silent?: boolean;
  /** Whether to display the floating speech bubble when audio is muted/unavailable (defaults to true). */
  showBubble?: boolean;
  /** Keep snappy hover pacing for top-level navigation cards (e.g. homepage). */
  allowFastHover?: boolean;
  /** Debounce rapid step actions so TTS speaks the latest settled result once. */
  coalesceKey?: string;
  /** Custom coalesce settle delay in ms (defaults to 420ms). */
  coalesceMs?: number;
  /**
   * Optional callback invoked once spoken TTS finishes (`end`/`error`/`timeout`), is replaced by
   * newer speech (`preempted`), or when audio does not play (`skipped`). Suppressed only on
   * explicit `stopSpeech()`.
   */
  onDone?: (reason: SpeechDoneReason) => void;
}

export interface HoverVoiceOptions {
  delayMs?: number;
  role?: VoiceRole;
  topic?: string;
  /** Whether to display the floating speech bubble when audio is muted/unavailable (defaults to true). */
  showBubble?: boolean;
  /** Keep snappy hover pacing for top-level navigation cards (e.g. homepage). */
  allowFastHover?: boolean;
}

const HOVER_DELAY_MS = 550;
const CHROME_HOVER_DELAY_MS = 320;
const STEP_COALESCE_MS = 420;
const SAME_TEXT_COOLDOWN_MS = 900;
const PRIORITY_GRACE_MS = 350;
const PRIORITY_UTTERANCE_MAX_MS = 15_000;

let bubbleEl: HTMLElement | null = null;
let bubbleTextEl: HTMLElement | null = null;
let hideTimer: number | null = null;
let pendingHoverTimer: number | null = null;
let pendingHoverOwner: HTMLElement | null = null;
let pendingCoalesceTimer: number | null = null;
let pendingCoalesceKey: string | null = null;
let lastSpokenText = '';
let lastSpokenAt = 0;
let lastPriorityAt = 0;
let currentUtteranceId = 0;
let activePriorityUtteranceId: number | null = null;
let activePriorityUtteranceAt = 0;
let priorityBubbleActive = false;
const activeUtterances = new Set<SpeechSynthesisUtterance>();
let settleActiveOnDone: ((reason: SpeechDoneReason | null) => void) | null = null;
let cachedVoices: SpeechSynthesisVoice[] = [];
let hookedSynth: SpeechSynthesis | null = null;

/** Removes emojis and extra whitespace so TTS reads natural English words cleanly. */
export function cleanSpeechText(text: string): string {
  return text
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function loadVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  const synth = window.speechSynthesis;
  if (hookedSynth !== synth) {
    hookedSynth = synth;
    cachedVoices = [];
    try {
      synth.addEventListener?.('voiceschanged', () => {
        try {
          if (hookedSynth !== synth) return;
          const list = synth.getVoices();
          if (list.length) cachedVoices = list;
        } catch {
          /* ignore */
        }
      });
    } catch {
      /* ignore */
    }
  }
  try {
    const list = synth.getVoices();
    if (list.length) cachedVoices = list;
  } catch {
    /* ignore */
  }
  return cachedVoices;
}

/** Triggers asynchronous browser voice loading early so British voices are ready on first tap. */
export function preloadVoices(): void {
  loadVoices();
}

const isBritish = (v: SpeechSynthesisVoice): boolean => /^en[-_]GB\b/i.test(v.lang);
const isAmerican = (v: SpeechSynthesisVoice): boolean => /^en[-_]US\b/i.test(v.lang);

export function pickEnglishVoice(voices: readonly SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  const english = voices.filter((v) => /^en([-_]|$)/i.test(v.lang));
  if (!english.length) return null;

  const british = english.filter(isBritish);
  if (british.length) {
    return (
      british.find((v) => /natural|neural|enhanced|premium/i.test(v.name))
      ?? british.find((v) => /google uk|libby|sonia|maisie|ryan|daniel|serena|kate|martha|arthur|oliver|stephanie/i.test(v.name))
      ?? british.find((v) => v.localService)
      ?? british[0]
    );
  }

  return (
    english.find((v) => /natural|neural|enhanced|premium|google us|samantha|aria|jenny|karen/i.test(v.name))
    ?? english.find((v) => isAmerican(v) && v.localService)
    ?? english.find(isAmerican)
    ?? english[0]
  );
}

function ensureBubble(): { root: HTMLElement; textEl: HTMLElement } | null {
  if (typeof document === 'undefined') return null;
  if (!bubbleEl || !bubbleEl.isConnected) {
    bubbleTextEl = h('span', { class: 'voice-bubble__text' });
    bubbleEl = h(
      'div',
      {
        class: 'voice-bubble',
        lang: 'en',
        'aria-live': 'off',
        hidden: true,
      },
      h('span', { class: 'voice-bubble__icon', 'aria-hidden': 'true' }, '🦜'),
      bubbleTextEl,
    );
    document.body.append(bubbleEl);
  }
  return { root: bubbleEl, textEl: bubbleTextEl! };
}

function positionBubble(bubble: HTMLElement, rect: DOMRect | null): void {
  bubble.classList.remove('voice-bubble--above', 'voice-bubble--below', 'voice-bubble--floating');
  if (!rect || (rect.width === 0 && rect.height === 0) || typeof window === 'undefined') {
    bubble.classList.add('voice-bubble--floating');
    bubble.style.left = '50%';
    bubble.style.top = '';
    bubble.style.setProperty('--tail-x', '50%');
    return;
  }

  const vw = window.innerWidth || 1024;
  const vh = window.innerHeight || 768;
  bubble.style.left = '0px';
  bubble.style.top = '0px';
  const bw = Math.min(bubble.offsetWidth || 240, vw - 24);
  const bh = bubble.offsetHeight || 52;
  const margin = 12;

  const anchorCenter = rect.left + rect.width / 2;
  const left = Math.max(margin, Math.min(vw - bw - margin, anchorCenter - bw / 2));
  const placeBelow = rect.top < bh + 18 && rect.bottom + bh + 18 < vh;
  const top = placeBelow
    ? Math.min(vh - bh - margin, rect.bottom + 10)
    : Math.max(margin, rect.top - bh - 10);

  const tailOffset = Math.max(18, Math.min(bw - 18, anchorCenter - left));
  bubble.classList.add(placeBelow ? 'voice-bubble--below' : 'voice-bubble--above');
  bubble.style.left = `${Math.round(left)}px`;
  bubble.style.top = `${Math.round(top)}px`;
  bubble.style.setProperty('--tail-x', `${Math.round(tailOffset)}px`);
}

function showBubble(displayText: string, anchorRect: DOMRect | null, durationMs: number): void {
  const parts = ensureBubble();
  if (!parts) return;
  if (hideTimer !== null) {
    window.clearTimeout(hideTimer);
    hideTimer = null;
  }
  parts.textEl.textContent = displayText;
  parts.root.hidden = false;
  parts.root.classList.add('voice-bubble--visible');
  positionBubble(parts.root, anchorRect);

  hideTimer = window.setTimeout(() => {
    hideBubble();
  }, durationMs);
}

function isSynthBusy(): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  const synth = window.speechSynthesis;
  return Boolean(synth.speaking || synth.pending);
}

function isPrioritySpeechActive(): boolean {
  if (pendingCoalesceTimer !== null) return true;
  if (priorityBubbleActive) return true;
  if (activePriorityUtteranceId === null) return false;
  if (Date.now() - activePriorityUtteranceAt > PRIORITY_UTTERANCE_MAX_MS) {
    activePriorityUtteranceId = null;
    return false;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    const synth = window.speechSynthesis;
    if (typeof synth.speaking === 'boolean' && typeof synth.pending === 'boolean') {
      if (!synth.speaking && !synth.pending) {
        activePriorityUtteranceId = null;
        return false;
      }
      return true;
    }
  }
  return true;
}

export function hideBubble(): void {
  if (hideTimer !== null) {
    window.clearTimeout(hideTimer);
    hideTimer = null;
  }
  priorityBubbleActive = false;
  if (bubbleEl) {
    bubbleEl.classList.remove('voice-bubble--visible');
    bubbleEl.hidden = true;
  }
  if (activePriorityUtteranceId !== null && !isSynthBusy()) {
    activePriorityUtteranceId = null;
  }
}

export function stopSpeech(): void {
  cancelPendingHover();
  cancelPendingCoalesce();
  settleActiveOnDone?.(null);
  settleActiveOnDone = null;
  activeUtterances.clear();
  lastSpokenText = '';
  lastSpokenAt = 0;
  lastPriorityAt = 0;
  currentUtteranceId += 1;
  activePriorityUtteranceId = null;
  priorityBubbleActive = false;
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      /* ignore */
    }
  }
  hideBubble();
}

function canSpeakWithSynth(): boolean {
  return (
    loadProgress().settings.sound &&
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

interface FallbackBubble {
  display: string;
  anchorRect: DOMRect | null;
  durationMs: number;
}

function speakUtterance(
  spoken: string,
  mode: SpeakMode,
  role: VoiceRole,
  topic: string,
  fallbackBubble?: FallbackBubble,
  onDone?: (reason: SpeechDoneReason) => void,
): void {
  if (!spoken || !canSpeakWithSynth()) {
    onDone?.('skipped');
    return;
  }

  // Replacing an active utterance notifies its onDone with 'preempted' so listeners never deadlock
  settleActiveOnDone?.('preempted');
  settleActiveOnDone = null;
  activeUtterances.clear();

  if (mode !== 'hover') {
    recordSpoken(topic, mode, Date.now(), role);
  }
  // Either audio OR bubble, never both at once (hide before acquiring priority lock)
  hideBubble();
  const id = ++currentUtteranceId;
  activePriorityUtteranceId = mode === 'hover' ? null : id;
  activePriorityUtteranceAt = mode === 'hover' ? 0 : Date.now();

  let doneCalled = false;
  let safetyTimer: number | null = null;
  let spokenUtterance: SpeechSynthesisUtterance | null = null;
  const finish = (reason: SpeechDoneReason | null) => {
    if (doneCalled) return;
    doneCalled = true;
    if (safetyTimer !== null) {
      window.clearTimeout(safetyTimer);
      safetyTimer = null;
    }
    if (settleActiveOnDone === finish) settleActiveOnDone = null;
    if (spokenUtterance) activeUtterances.delete(spokenUtterance);
    if (reason !== null) onDone?.(reason);
  };
  if (onDone) {
    settleActiveOnDone = finish;
    const maxWaitMs = Math.min(14_000, Math.max(3500, spoken.length * 145));
    safetyTimer = window.setTimeout(() => {
      if (id === currentUtteranceId) {
        currentUtteranceId += 1;
        if (activePriorityUtteranceId === id) activePriorityUtteranceId = null;
        try {
          window.speechSynthesis.cancel();
        } catch {
          /* ignore */
        }
        finish('timeout');
      }
    }, maxWaitMs);
  }

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(spoken);
    spokenUtterance = utterance;
    activeUtterances.add(utterance);
    const voice = pickEnglishVoice(loadVoices());
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    } else {
      utterance.lang = 'en-GB';
    }
    utterance.rate = 0.92;
    utterance.pitch = 1.05;

    let started = false;
    let recorded = mode !== 'hover';
    const markSpoken = () => {
      if (recorded) return;
      recorded = true;
      recordSpoken(topic, mode, Date.now(), role);
    };
    const clearPriority = () => {
      if (activePriorityUtteranceId === id) activePriorityUtteranceId = null;
    };
    utterance.onstart = () => {
      started = true;
      markSpoken();
    };
    utterance.onend = () => {
      markSpoken();
      clearPriority();
      activeUtterances.delete(utterance);
      if (id === currentUtteranceId) finish('end');
    };
    utterance.onerror = () => {
      clearPriority();
      activeUtterances.delete(utterance);
      if (!started && id === currentUtteranceId) {
        if (lastSpokenText === spoken) lastSpokenText = '';
        if (mode !== 'hover' && fallbackBubble) {
          showBubble(fallbackBubble.display, fallbackBubble.anchorRect, fallbackBubble.durationMs);
          priorityBubbleActive = true;
        }
      }
      if (id === currentUtteranceId) finish('error');
    };

    window.speechSynthesis.speak(utterance);
  } catch {
    if (activePriorityUtteranceId === id) activePriorityUtteranceId = null;
    if (lastSpokenText === spoken) lastSpokenText = '';
    if (mode !== 'hover' && fallbackBubble) {
      showBubble(fallbackBubble.display, fallbackBubble.anchorRect, fallbackBubble.durationMs);
      priorityBubbleActive = true;
    }
    finish('error');
  }
}

export function speakEnglish(text: string, opts: SpeakOptions = {}): void {
  const mode = opts.mode ?? 'click';
  const role: VoiceRole = opts.role ?? (mode === 'hover' ? 'vocab' : mode === 'event' ? 'event' : 'explicit');
  const wantBubble = opts.showBubble !== false;
  const spoken = cleanSpeechText(text);
  const display = cleanSpeechText(opts.displayText ?? text) || text.trim();
  if (!spoken && !display) {
    opts.onDone?.('skipped');
    return;
  }
  const topic = opts.topic ?? spoken;

  const now = Date.now();
  if (mode === 'hover') {
    if (spoken === lastSpokenText && now - lastSpokenAt < SAME_TEXT_COOLDOWN_MS) {
      opts.onDone?.('skipped');
      return;
    }
    if (now - lastPriorityAt < PRIORITY_GRACE_MS || isPrioritySpeechActive()) {
      opts.onDone?.('skipped');
      return;
    }
  }

  let anchorRect: DOMRect | null = null;
  if (wantBubble && opts.anchor && opts.anchor.isConnected) {
    anchorRect = opts.anchor.getBoundingClientRect();
  }

  const fallbackMs = Math.min(7000, Math.max(2000, display.length * 85));

  const deliver = (at: number) => {
    const decision = opts.silent
      ? { showBubble: wantBubble, speakAudio: false }
      : decideSpeech({ role, mode, topic, text: spoken, now: at, allowFastHover: opts.allowFastHover });

    const shouldSpeak = Boolean(spoken) && decision.speakAudio && canSpeakWithSynth();
    const shouldShowBubble = wantBubble && !shouldSpeak && decision.showBubble;
    if (!shouldShowBubble && !shouldSpeak) {
      opts.onDone?.('skipped');
      return;
    }

    if (mode !== 'hover') {
      cancelPendingHover();
      if (!opts.coalesceKey) cancelPendingCoalesce();
      lastPriorityAt = at;
    }

    lastSpokenText = spoken;
    lastSpokenAt = at;

    if (shouldSpeak) {
      const fallback = wantBubble ? { display, anchorRect, durationMs: fallbackMs } : undefined;
      speakUtterance(spoken, mode, role, topic, fallback, opts.onDone);
      return;
    }

    if (!opts.silent) {
      recordSpoken(topic, mode, at, role);
    }
    showBubble(display, anchorRect, fallbackMs);
    priorityBubbleActive = mode !== 'hover';
    opts.onDone?.('skipped');
  };

  if (opts.coalesceKey && mode !== 'hover') {
    cancelPendingHover();
    cancelPendingCoalesce();
    lastPriorityAt = now;
    pendingCoalesceKey = opts.coalesceKey;
    pendingCoalesceTimer = window.setTimeout(() => {
      pendingCoalesceTimer = null;
      pendingCoalesceKey = null;
      deliver(Date.now());
    }, opts.coalesceMs ?? STEP_COALESCE_MS);
    return;
  }

  deliver(now);
}

export function cancelPendingHover(owner?: HTMLElement): void {
  if (owner && pendingHoverOwner !== owner) return;
  if (pendingHoverTimer !== null) {
    window.clearTimeout(pendingHoverTimer);
    pendingHoverTimer = null;
  }
  pendingHoverOwner = null;
}

export function cancelPendingCoalesce(key?: string): void {
  if (key && pendingCoalesceKey !== key) return;
  if (pendingCoalesceTimer !== null) {
    window.clearTimeout(pendingCoalesceTimer);
    pendingCoalesceTimer = null;
  }
  pendingCoalesceKey = null;
}

/** Attaches mouseover (pointerenter) English voice (or bubble when muted) to an element. */
export function addHoverVoice<T extends HTMLElement>(
  el: T,
  textOrFn: string | (() => string),
  delayOrOpts: number | HoverVoiceOptions = HOVER_DELAY_MS,
): T {
  const opts: HoverVoiceOptions = typeof delayOrOpts === 'number'
    ? { delayMs: delayOrOpts }
    : delayOrOpts;
  const role: VoiceRole = opts.role ?? 'vocab';
  const delayMs = opts.delayMs ?? (role === 'chrome' ? CHROME_HOVER_DELAY_MS : HOVER_DELAY_MS);

  const onEnter = (e: Event) => {
    const pe = e as PointerEvent;
    if (pe.pointerType === 'touch') return;
    cancelPendingHover();
    pendingHoverOwner = el;
    pendingHoverTimer = window.setTimeout(() => {
      pendingHoverTimer = null;
      pendingHoverOwner = null;
      if (!el.isConnected || ('disabled' in el && Boolean(el.disabled))) return;
      const text = typeof textOrFn === 'function' ? textOrFn() : textOrFn;
      if (text) {
        speakEnglish(text, {
          anchor: el,
          mode: 'hover',
          role,
          topic: opts.topic,
          showBubble: opts.showBubble,
          allowFastHover: opts.allowFastHover,
        });
      }
    }, delayMs);
  };
  const onCancel = () => cancelPendingHover(el);
  el.addEventListener('pointerenter', onEnter);
  el.addEventListener('pointerleave', onCancel);
  el.addEventListener('pointercancel', onCancel);
  return el;
}
