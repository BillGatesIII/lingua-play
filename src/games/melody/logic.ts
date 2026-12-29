import type { Bi } from '../../shared/i18n';
import { pick, randInt, type Rng } from '../../shared/rng';

export type ShellNoteId = 'do' | 're' | 'mi' | 'sol' | 'la';

export interface ShellNote {
  id: ShellNoteId;
  emoji: string;
  solfege: string;
  name: Bi;
  /** Warm pentatonic marimba frequency in Hz. */
  freq: number;
  hex: string;
  colorHex: number;
}

export const SHELL_NOTES: readonly ShellNote[] = [
  { id: 'do', emoji: '🐚', solfege: 'Do', name: { es: 'Perla', en: 'pearl' }, freq: 523.25, hex: '#ff6b6b', colorHex: 0xff6b6b },
  { id: 're', emoji: '⭐', solfege: 'Re', name: { es: 'Estrella', en: 'star' }, freq: 587.33, hex: '#ffd23f', colorHex: 0xffd23f },
  { id: 'mi', emoji: '🌊', solfege: 'Mi', name: { es: 'Ola', en: 'wave' }, freq: 659.25, hex: '#2ec4b6', colorHex: 0x2ec4b6 },
  { id: 'sol', emoji: '🌺', solfege: 'Sol', name: { es: 'Hibisco', en: 'hibiscus' }, freq: 783.99, hex: '#ff7eb6', colorHex: 0xff7eb6 },
  { id: 'la', emoji: '🌙', solfege: 'La', name: { es: 'Luna', en: 'moon' }, freq: 880.0, hex: '#7c5cff', colorHex: 0x7c5cff },
];

export const SHELL_BY_ID: Record<ShellNoteId, ShellNote> = Object.fromEntries(
  SHELL_NOTES.map((n) => [n.id, n]),
) as Record<ShellNoteId, ShellNote>;

export const MELODY_LENGTH = 5;

export const MELODY_BADGES = ['🎵', '🎶', '🎸', '🎺', '🥁', '🎻', '🪘', '🎹', '🪇', '🎷'] as const;

export const MELODY_BADGE_NAMES: Record<(typeof MELODY_BADGES)[number], string> = {
  '🎵': 'musical note',
  '🎶': 'melody',
  '🎸': 'guitar',
  '🎺': 'trumpet',
  '🥁': 'drum',
  '🎻': 'violin',
  '🪘': 'bongo drum',
  '🎹': 'piano',
  '🪇': 'maracas',
  '🎷': 'saxophone',
};

export type MelodyMode = 'echo' | 'mirror';

export interface MelodyPuzzle {
  stage: number;
  mode: MelodyMode;
  /** Sequence Coral plays on the glowing sea-shells. */
  demo: ShellNoteId[];
  /** Sequence the player needs to tap (reversed when `mode === 'mirror'`). */
  expected: ShellNoteId[];
  songName: Bi;
  instruction: Bi;
}

const NOTE_IDS: readonly ShellNoteId[] = SHELL_NOTES.map((n) => n.id);

function isPalindrome(seq: readonly ShellNoteId[]): boolean {
  for (let i = 0; i < Math.floor(seq.length / 2); i++) {
    if (seq[i] !== seq[seq.length - 1 - i]) return false;
  }
  return true;
}

function buildMusicalSequence(rng: Rng, length: number, allowRepeats: boolean, avoidPalindrome: boolean): ShellNoteId[] {
  for (let attempt = 0; attempt < 24; attempt++) {
    const seq: ShellNoteId[] = [];
    for (let i = 0; i < length; i++) {
      const prev = seq[i - 1];
      let pool = NOTE_IDS;
      if (!allowRepeats) {
        pool = NOTE_IDS.filter((id) => !seq.includes(id));
      } else if (prev && seq[i - 2] === prev) {
        // Never allow 3 identical notes in a row
        pool = NOTE_IDS.filter((id) => id !== prev);
      }
      seq.push(pool[randInt(rng, 0, pool.length - 1)]);
    }
    const distinct = new Set(seq).size;
    if (distinct < Math.min(3, length)) continue;
    if (avoidPalindrome && isPalindrome(seq)) continue;
    return seq;
  }
  const fallback: ShellNoteId[] = length === 3 ? ['do', 'mi', 'la'] : ['do', 're', 'mi', 'sol', 'la'];
  return fallback.slice(0, length);
}

/** Generates a 5-stage musical memory & reverse-echo challenge for ages 7-14. */
export function generateMelody(rng: Rng, stage: number): MelodyPuzzle {
  if (stage === 0) {
    const demo = buildMusicalSequence(rng, 3, false, false);
    return {
      stage,
      mode: 'echo',
      demo,
      expected: [...demo],
      songName: { es: 'Brisa marina', en: 'Sea breeze' },
      instruction: {
        es: 'Escucha las tres caracolas y repite la melodía en el mismo orden.',
        en: 'Listen to the three shells and repeat the melody in the same order.',
      },
    };
  }

  if (stage === 1) {
    const demo = buildMusicalSequence(rng, 4, true, false);
    return {
      stage,
      mode: 'echo',
      demo,
      expected: [...demo],
      songName: { es: 'Danza de olas', en: 'Wave dance' },
      instruction: {
        es: '¡Cuatro notas brillantes! Observa el ritmo y tócalo igual.',
        en: 'Four sparkling notes! Watch the rhythm and play it back.',
      },
    };
  }

  if (stage === 2) {
    const demo = buildMusicalSequence(rng, 3, false, true);
    return {
      stage,
      mode: 'mirror',
      demo,
      expected: [...demo].reverse(),
      songName: { es: 'Eco al revés', en: 'Backwards echo' },
      instruction: {
        es: '🪞 ¡Reto espejo! Toca estas tres notas AL REVÉS, desde la última hasta la primera.',
        en: 'Mirror challenge! Play these three notes backwards, from last to first.',
      },
    };
  }

  if (stage === 3) {
    const demo = buildMusicalSequence(rng, 5, true, false);
    return {
      stage,
      mode: 'echo',
      demo,
      expected: [...demo],
      songName: { es: 'Canción del arrecife', en: 'Reef song' },
      instruction: {
        es: '¡Cinco notas mágicas! Sigue la melodía completa del arrecife.',
        en: 'Five magic notes! Follow the full reef melody.',
      },
    };
  }

  const demo = buildMusicalSequence(rng, 4, true, true);
  return {
    stage,
    mode: 'mirror',
    demo,
    expected: [...demo].reverse(),
    songName: { es: 'Gran sinfonía espejo', en: 'Grand mirror symphony' },
    instruction: {
      es: '🪞 ¡Gran final al revés! Toca las cuatro notas en orden inverso.',
      en: 'Grand backwards finale! Play all four notes in reverse order.',
    },
  };
}

export type MelodyCheckResult =
  | { status: 'playing'; matchedCount: number }
  | { status: 'solved'; matchedCount: number }
  | { status: 'wrong'; wrongIndex: number; expected: ShellNoteId; actual: ShellNoteId };

/** Checks the player's current note taps against the expected sequence. */
export function evaluateMelodyTap(
  puzzle: MelodyPuzzle,
  played: readonly ShellNoteId[],
): MelodyCheckResult {
  for (let i = 0; i < played.length; i++) {
    if (played[i] !== puzzle.expected[i]) {
      return {
        status: 'wrong',
        wrongIndex: i,
        expected: puzzle.expected[i],
        actual: played[i],
      };
    }
  }
  if (played.length >= puzzle.expected.length) {
    return { status: 'solved', matchedCount: puzzle.expected.length };
  }
  return { status: 'playing', matchedCount: played.length };
}

export function melodyMistake(rng: Rng, mode: MelodyMode): { badge: string; text: Bi } {
  if (mode === 'mirror') {
    return pick(rng, [
      {
        badge: '🦀',
        text: {
          es: '🦀 ¡Un cangrejo bailó al derecho! Recuerda empezar por la última nota.',
          en: 'A crab danced forwards! Remember to start with the very last note.',
        },
      },
      {
        badge: '🫧',
        text: {
          es: '🫧 ¡Burbujas traviesas! Escucha otra vez y toca las notas del final al principio.',
          en: 'Cheeky bubbles! Listen again and play the notes from last to first.',
        },
      },
    ]);
  }
  return pick(rng, [
    {
      badge: '🐟',
      text: {
        es: '🐟 ¡Un pececillo se coló en el compás! Pulsa Escuchar y prueba otra vez.',
        en: 'A little fish swam into the beat! Tap Listen and try again.',
      },
    },
    {
      badge: '🦀',
      text: {
        es: '🦀 ¡Chas-chas! Ese cangrejo tocó otra caracola. Inténtalo de nuevo.',
        en: 'Snap-snap! That crab tapped another shell. Have another go.',
      },
    },
    {
      badge: '🫧',
      text: {
        es: '🫧 ¡Casi! Sigue los colores y el sonido de cada caracola.',
        en: 'So close! Follow the colours and sound of each shell.',
      },
    },
  ]);
}
