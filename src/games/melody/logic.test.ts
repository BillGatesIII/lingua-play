import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../shared/rng';
import {
  evaluateMelodyTap,
  generateMelody,
  MELODY_BADGE_NAMES,
  MELODY_BADGES,
  MELODY_LENGTH,
  melodyMistake,
  SHELL_BY_ID,
  SHELL_NOTES,
} from './logic';

describe('melody reef logic', () => {
  it('defines 5 distinct pentatonic shell notes and 10 unique badges', () => {
    expect(SHELL_NOTES).toHaveLength(5);
    expect(new Set(SHELL_NOTES.map((n) => n.id)).size).toBe(5);
    expect(new Set(MELODY_BADGES).size).toBe(10);
    for (const badge of MELODY_BADGES) {
      expect(MELODY_BADGE_NAMES[badge]).toBeTruthy();
    }
    expect(SHELL_BY_ID.do.freq).toBeLessThan(SHELL_BY_ID.la.freq);
  });

  it('generates progressive echo and non-palindrome mirror melodies across 5 stages', () => {
    const rng = mulberry32(4242);
    for (let s = 0; s < MELODY_LENGTH; s++) {
      const p = generateMelody(rng, s);
      expect(p.demo.length).toBeGreaterThanOrEqual(3);
      expect(p.expected.length).toBe(p.demo.length);
      if (p.mode === 'echo') {
        expect(p.expected).toEqual(p.demo);
      } else {
        expect(p.expected).toEqual([...p.demo].reverse());
        expect(p.expected).not.toEqual(p.demo);
      }
    }
    expect(generateMelody(rng, 2).mode).toBe('mirror');
    expect(generateMelody(rng, 4).mode).toBe('mirror');
  });

  it('evaluates note taps for playing, wrong, and solved states', () => {
    const rng = mulberry32(99);
    const puzzle = generateMelody(rng, 2);
    expect(evaluateMelodyTap(puzzle, [])).toEqual({ status: 'playing', matchedCount: 0 });
    expect(evaluateMelodyTap(puzzle, [puzzle.expected[0]])).toEqual({ status: 'playing', matchedCount: 1 });
    expect(evaluateMelodyTap(puzzle, puzzle.expected)).toEqual({
      status: 'solved',
      matchedCount: puzzle.expected.length,
    });

    const wrongNote = SHELL_NOTES.find((n) => n.id !== puzzle.expected[0])!.id;
    const res = evaluateMelodyTap(puzzle, [wrongNote]);
    expect(res.status).toBe('wrong');
    expect(melodyMistake(rng, 'mirror').text.es).toBeTruthy();
    expect(melodyMistake(rng, 'echo').text.en).toBeTruthy();
  });
});
