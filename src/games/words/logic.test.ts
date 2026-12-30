import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../shared/rng';
import { WORDS, generateWordPuzzle, isWordSolved, selectedWord, wordLetterCount, wordMistake } from './logic';

describe('word puzzle logic', () => {
  it('creates usable letter tiles across all steps and languages', () => {
    for (let index = 0; index < 5; index++) {
      for (const lang of ['es', 'en'] as const) {
        const puzzle = generateWordPuzzle(mulberry32(15 + index), index, lang);
        expect(puzzle.tiles.length).toBeGreaterThan(wordLetterCount(puzzle, lang));
        expect(puzzle.tiles.map((tile) => tile.id)).toEqual(puzzle.tiles.map((_, i) => i));
      }
    }
  });

  it('assembles and recognizes the answer from selected tile ids', () => {
    const puzzle = generateWordPuzzle(mulberry32(21), 0, 'es');
    const answer = puzzle.answer.es;
    const correctIds = [...answer].reduce<number[]>((selected, letter) => {
      const tile = puzzle.tiles.find((candidate) => candidate.letter === letter && !selected.includes(candidate.id));
      if (tile) selected.push(tile.id);
      return selected;
    }, []);
    expect(selectedWord(puzzle, correctIds)).toBe(answer);
    expect(isWordSolved(puzzle, correctIds, 'es')).toBe(true);
    expect(isWordSolved(puzzle, correctIds.slice(1), 'es')).toBe(false);
  });

  it('has a rich pack of keyboard-typeable Spanish words with unique emojis', () => {
    expect(WORDS.length).toBeGreaterThanOrEqual(45);
    expect(new Set(WORDS.map((w) => w.emoji)).size).toBe(WORDS.length);
    for (const w of WORDS) {
      expect(w.answer.es).toMatch(/^[a-z]+$/);
      expect(w.answer.en).toMatch(/^[a-z]+( [a-z]+)*$/);
      expect(w.clue.es.length).toBeGreaterThan(5);
      expect(w.clue.en.length).toBeGreaterThan(5);
    }
  });

  it('respects excluded emojis and formats playful word mistakes', () => {
    const rng = mulberry32(31);
    const excluded = WORDS.slice(0, 10).map((w) => w.emoji);
    for (let i = 0; i < 5; i++) {
      const p = generateWordPuzzle(rng, i, 'es', excluded);
      expect(excluded).not.toContain(p.emoji);
    }
    const mistake = wordMistake('gato', rng);
    expect(mistake.es).toContain('GATO');
    expect(mistake.en).toContain('GATO');
  });

  it('never generates whitespace tiles even for multi-word English entries like ice cream', () => {
    const excludeAllButIceCream = WORDS.filter((w) => w.emoji !== '🍦').map((w) => w.emoji);
    const puzzle = generateWordPuzzle(mulberry32(9), 4, 'en', excludeAllButIceCream);
    expect(puzzle.answer.en).toBe('ice cream');
    expect(puzzle.tiles.every((t) => !/\s/.test(t.letter))).toBe(true);
    expect(wordLetterCount(puzzle, 'en')).toBe(8);
    const ids = [...'icecream'].reduce<number[]>((acc, ch) => {
      const tile = puzzle.tiles.find((t) => t.letter === ch && !acc.includes(t.id));
      if (tile) acc.push(tile.id);
      return acc;
    }, []);
    expect(isWordSolved(puzzle, ids, 'en')).toBe(true);
  });
});
