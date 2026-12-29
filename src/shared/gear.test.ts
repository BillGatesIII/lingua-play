import { describe, expect, it } from 'vitest';
import {
  evaluateGearUnlocks,
  GEAR_BY_ID,
  GEAR_CATALOG,
  gearUnlockHint,
  progressCountForSource,
} from './gear';
import { rewardShelfTotal } from './rewards';
import { defaultProgress } from './storage';

describe('gear catalog & unlocks', () => {
  it('has 39 unique gear items covering all 4 slots and every game plus quests', () => {
    expect(GEAR_CATALOG.length).toBe(39);
    const ids = new Set(GEAR_CATALOG.map((item) => item.id));
    expect(ids.size).toBe(39);
    expect(Object.keys(GEAR_BY_ID).length).toBe(39);

    const slots = new Set(GEAR_CATALOG.map((item) => item.slot));
    expect([...slots].sort()).toEqual(['accessory', 'back', 'hand', 'hat']);

    for (const item of GEAR_CATALOG) {
      if (item.source !== 'quests') {
        expect(item.requiredCount).toBeLessThanOrEqual(rewardShelfTotal(item.source));
      }
    }
  });

  it('unlocks items progressively based on progress stickers, counts, and completed quests', () => {
    const p = defaultProgress();
    expect(evaluateGearUnlocks(p, 0, [])).toEqual([]);

    p.market.stickers = ['🍎'];
    p.colors.painted = 3;
    p.melody.played = 3;
    p.balance.weighed = 1;
    p.stars.badges = ['⭐', '🌙', '☄️'];
    p.mosaic.tiled = 5;
    const first = evaluateGearUnlocks(p, 1, []);
    expect(first).toContain('market-apron');
    expect(first).not.toContain('wicker-basket');
    expect(first).toContain('artist-beret');
    expect(first).toContain('rainbow-scarf');
    expect(first).toContain('explorer-hat');
    expect(first).toContain('coral-headphones');
    expect(first).toContain('maraca-wand');
    expect(first).not.toContain('shell-cape');
    expect(first).toContain('builder-helmet');
    expect(first).toContain('astro-visor');
    expect(first).toContain('star-wand');
    expect(first).toContain('mosaic-visor');
    expect(first).toContain('tile-trowel');
    expect(first).toContain('turtle-shell-pack');

    const second = evaluateGearUnlocks(p, 1, first);
    expect(second).toEqual([]);
    expect(progressCountForSource(p, 1, 'colors')).toBe(3);
    expect(progressCountForSource(p, 1, 'mosaic')).toBe(5);
  });

  it('produces friendly bilingual unlock hints', () => {
    const hat = GEAR_BY_ID['explorer-hat'];
    expect(gearUnlockHint(hat).es).toContain('misión');
    expect(gearUnlockHint(hat).en).toContain('quest');
    const apron = GEAR_BY_ID['market-apron'];
    expect(gearUnlockHint(apron).es).toContain('Mercado del Sol');
    expect(gearUnlockHint(apron).en).toContain('Market Quest');
    const visor = GEAR_BY_ID['astro-visor'];
    expect(gearUnlockHint(visor).es).toContain('Observatorio Estelar');
    expect(gearUnlockHint(visor).en).toContain('Star Observatory');
  });
});
