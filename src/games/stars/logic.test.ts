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
    expect(starsMistake(rng, true).es).toBeTruthy();
    for (let i = 0; i < 6; i++) {
      const noAxisFb = starsMistake(mulberry32(i + 1), false);
      expect(noAxisFb.es.toLowerCase()).not.toContain('espejo');
      expect(noAxisFb.en.toLowerCase()).not.toContain('mirror');
    }

    // evaluateStars deduplicates repeated points cleanly
    const dupTarget = [p.targetStars[0], p.targetStars[0]];
    expect(evaluateStars(p, dupTarget).solved).toBe(p.targetStars.length === 1);
    const wrongPt = { x: 0, y: 0 };
    const nonTarget = isFixedStar(p, wrongPt) || p.targetStars.some((t) => t.x === wrongPt.x && t.y === wrongPt.y)
      ? { x: 4, y: 0 }
      : wrongPt;
    expect(evaluateStars(p, [nonTarget, nonTarget]).extra).toHaveLength(1);
  });

  it('connects every fixed star in Stage 2 constellations (including Twin Kite center)', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const p = generateStarPuzzle(mulberry32(seed), 2);
      const edgePoints = new Set(p.edges.flatMap(([a, b]) => [pointKey(a), pointKey(b)]));
      for (const f of p.fixedStars) {
        expect(edgePoints.has(pointKey(f)), `${p.name.en} floating fixed star ${pointKey(f)}`).toBe(true);
      }
    }
  });
});
