import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../shared/rng';
import {
  BALANCE_BADGE_NAMES,
  BALANCE_BADGES,
  BALANCE_LENGTH,
  balanceDiff,
  balanceMistake,
  beamTiltNormalized,
  generateBalance,
  isBalanced,
  sumWeights,
} from './logic';

describe('balance workshop logic', () => {
  it('defines 10 unique badges with English labels', () => {
    expect(new Set(BALANCE_BADGES).size).toBe(10);
    for (const badge of BALANCE_BADGES) {
      expect(BALANCE_BADGE_NAMES[badge]).toBeTruthy();
    }
  });

  it('generates consistent 5-stage visual algebra puzzles with positive targetAdded', () => {
    const rng = mulberry32(777);
    const kinds = new Set<string>();
    for (let s = 0; s < BALANCE_LENGTH; s++) {
      const p = generateBalance(rng, s);
      kinds.add(p.kind);
      expect(p.leftTotal).toBeGreaterThan(0);
      expect(p.targetAdded).toBe(p.leftTotal - p.rightFixedTotal);
      expect(p.targetAdded).toBeGreaterThanOrEqual(1);
      expect(isBalanced(p, [p.targetAdded])).toBe(true);
      expect(balanceDiff(p, [])).toBe(-p.targetAdded);
      expect(beamTiltNormalized(p, [p.targetAdded])).toBe(0);
      expect(beamTiltNormalized(p, [])).toBeLessThan(0);
      expect(beamTiltNormalized(p, [p.targetAdded + 10])).toBeGreaterThan(0);
    }
    expect(kinds.size).toBe(5);
  });

  it('computes weight sums and directional feedback accurately', () => {
    const rng = mulberry32(12);
    expect(sumWeights([1, 2, 5, 10])).toBe(18);
    expect(balanceMistake(-3, rng).es).toBeTruthy();
    expect(balanceMistake(4, rng).en).toBeTruthy();
  });
});
