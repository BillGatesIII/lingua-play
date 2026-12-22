import { describe, expect, it } from 'vitest';
import {
  evaluateGearUnlocks,
  GEAR_BY_ID,
  GEAR_CATALOG,
  gearUnlockHint,
  progressCountForSource,
} from './gear';
import { defaultProgress } from './storage';

describe('gear catalog & unlocks', () => {
  it('has 27 unique gear items covering all 4 slots and every game plus quests', () => {
    expect(GEAR_CATALOG.length).toBe(27);
    const ids = new Set(GEAR_CATALOG.map((item) => item.id));
    expect(ids.size).toBe(27);
    expect(Object.keys(GEAR_BY_ID).length).toBe(27);

    const slots = new Set(GEAR_CATALOG.map((item) => item.slot));
    expect([...slots].sort()).toEqual(['accessory', 'back', 'hand', 'hat']);
  });

  it('unlocks items progressively based on progress stickers, counts, and completed quests', () => {
    const p = defaultProgress();
    expect(evaluateGearUnlocks(p, 0, [])).toEqual([]);

    p.market.stickers = ['🍎'];
    p.colors.painted = 3;
    const first = evaluateGearUnlocks(p, 1, []);
    expect(first).toContain('market-apron');
    expect(first).not.toContain('wicker-basket');
    expect(first).toContain('artist-beret');
    expect(first).toContain('rainbow-scarf');
    expect(first).toContain('explorer-hat');

    const second = evaluateGearUnlocks(p, 1, first);
    expect(second).toEqual([]);
    expect(progressCountForSource(p, 1, 'colors')).toBe(3);
  });

  it('produces friendly bilingual unlock hints', () => {
    const hat = GEAR_BY_ID['explorer-hat'];
    expect(gearUnlockHint(hat).es).toContain('misión');
    expect(gearUnlockHint(hat).en).toContain('quest');
    const apron = GEAR_BY_ID['market-apron'];
    expect(gearUnlockHint(apron).es).toContain('Mercado del Sol');
    expect(gearUnlockHint(apron).en).toContain('Market Quest');
  });
});
