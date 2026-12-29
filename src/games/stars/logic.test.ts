import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../shared/rng';
import {
  coordLabel,
  evaluateStars,
  generateStarPuzzle,
  isFixedStar,
  pointKey,
  STAR_BADGE_NAMES,
  STAR_BADGES,
  STAR_GRID_SIZE,
  STARS_LENGTH,
  starsMistake,
  toggleStarSelection,
} from './logic';

describe('star observatory logic', () => {
  it('defines 10 unique badges with English labels', () => {
    expect(new Set(STAR_BADGES).size).toBe(10);
    for (const badge of STAR_BADGES) {
      expect(STAR_BADGE_NAMES[badge]).toBeTruthy();
    }
  });

  it('generates valid non-overlapping fixed and target stars inside 5x5 grid across all 5 stages', () => {
    const rng = mulberry32(12345);
    for (let s = 0; s < STARS_LENGTH; s++) {
      const p = generateStarPuzzle(rng, s);
      const fixedKeys = new Set(p.fixedStars.map(pointKey));
      const targetKeys = new Set(p.targetStars.map(pointKey));
      expect(fixedKeys.size).toBe(p.fixedStars.length);
      expect(targetKeys.size).toBe(p.targetStars.length);
      for (const pt of [...p.fixedStars, ...p.targetStars]) {
        expect(pt.x).toBeGreaterThanOrEqual(0);
        expect(pt.x).toBeLessThan(STAR_GRID_SIZE);
        expect(pt.y).toBeGreaterThanOrEqual(0);
        expect(pt.y).toBeLessThan(STAR_GRID_SIZE);
      }
      for (const k of targetKeys) {
        expect(fixedKeys.has(k)).toBe(false);
      }
      expect(evaluateStars(p, p.targetStars).solved).toBe(true);
      expect(evaluateStars(p, []).solved).toBe(false);
    }
  });

  it('toggles selections cleanly without selecting fixed stars and formats coordinates', () => {
    const rng = mulberry32(9001);
    const p = generateStarPuzzle(rng, 0);
    expect(coordLabel({ x: 0, y: 0 })).toBe('A1');
    expect(coordLabel({ x: 4, y: 4 })).toBe('E5');
    expect(isFixedStar(p, p.fixedStars[0])).toBe(true);

    // Fixed star cannot be toggled
    expect(toggleStarSelection(p, [], p.fixedStars[0])).toEqual([]);

    // Target star toggles on and off
    const on = toggleStarSelection(p, [], p.targetStars[0]);
    expect(on).toEqual([p.targetStars[0]]);
    const off = toggleStarSelection(p, on, p.targetStars[0]);
    expect(off).toEqual([]);
    expect(starsMistake(rng).es).toBeTruthy();
  });
});
