import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyAlbumCode, applyWorldCode, decodeAlbumCode, decodeWorldCode, encodeAlbumCode, encodeWorldCode } from './albumCode';
import { GEAR_CATALOG } from './gear';
import { defaultProfile, loadProfile, resetProfile, updateProfile } from './profile';
import { SHELF_EMOJI_ENGLISH, type RewardShelf } from './rewards';
import { clearProgress, defaultProgress, loadProgress, updateProgress } from './storage';

describe('albumCode', () => {
  beforeEach(() => {
    localStorage.clear();
    clearProgress();
  });

  it('returns an empty string when no stickers are collected', () => {
    expect(encodeAlbumCode(defaultProgress())).toBe('');
  });

  it('round-trips stickers across multiple shelves including shared emojis', () => {
    const p = defaultProgress();
    p.market.stickers = ['🍎', '🧀'];
    p.compass.treasures = ['💎', '👑', '🗝️'];
    p.colors.colours = ['🌲', '🌸'];
    p.station.stamps = ['🌲'];
    p.garden.flowers = ['🌸'];

    const code = encodeAlbumCode(p);
    expect(code.startsWith('LP1-')).toBe(true);

    const decoded = decodeAlbumCode(code);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.count).toBe(9);
    expect(decoded.stickers.market).toEqual(['🍎', '🧀']);
    expect(decoded.stickers.compass).toEqual(['💎', '👑', '🗝️']);
    expect(decoded.stickers.colors).toEqual(['🌸', '🌲']);
    expect(decoded.stickers.station).toEqual(['🌲']);
    expect(decoded.stickers.garden).toEqual(['🌸']);
  });

  it('accepts lowercase, spaces, missing hyphens, unicode dashes, fullwidth chars, and O/I/L lookalikes including in prefix', () => {
    const p = defaultProgress();
    p.market.stickers = ['🍎'];
    p.detective.badges = ['🍪'];
    const code = encodeAlbumCode(p);

    const noisy = code.toLowerCase().replace(/-/g, ' ').replace(/0/g, 'o').replace(/1/g, 'l');
    const decoded = decodeAlbumCode(noisy);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.stickers.market).toEqual(['🍎']);
    expect(decoded.stickers.detective).toEqual(['🍪']);

    const fullwidthAndDashes = `ｌｐｉ–${code.slice(4).replace(/-/g, '—')}`;
    const decodedFw = decodeAlbumCode(fullwidthAndDashes);
    expect(decodedFw.ok).toBe(true);
    if (!decodedFw.ok) return;
    expect(decodedFw.stickers.market).toEqual(['🍎']);
    expect(decodedFw.stickers.detective).toEqual(['🍪']);
  });

  it('rejects empty, malformed, overlong, and typo-corrupted codes', () => {
    expect(decodeAlbumCode('   ')).toEqual({ ok: false, error: 'empty' });
    expect(decodeAlbumCode('HELLO')).toEqual({ ok: false, error: 'format' });
    expect(decodeAlbumCode('LP1-!')).toEqual({ ok: false, error: 'format' });
    expect(decodeAlbumCode(`LP1-${'A'.repeat(40)}`)).toEqual({ ok: false, error: 'format' });
    expect(decodeAlbumCode(`LP1-${'A'.repeat(300)}`)).toEqual({ ok: false, error: 'format' });

    // Even if a checksum happens to match, a zero mask or out-of-range mask is rejected as format error.
    const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
    const findChecksumMatch = (payload: string) => {
      for (const a of alphabet) {
        for (const b of alphabet) {
          const res = decodeAlbumCode(`LP1-${payload}${a}${b}`);
          if (res.ok || res.error === 'format') return res;
        }
      }
      return null;
    };
    expect(findChecksumMatch('0')).toEqual({ ok: false, error: 'format' });
    expect(findChecksumMatch('01')).toEqual({ ok: false, error: 'format' });
    expect(findChecksumMatch('Z'.repeat(36))).toEqual({ ok: false, error: 'format' });

    const p = defaultProgress();
    p.market.stickers = ['🍎', '🍞'];
    const code = encodeAlbumCode(p);
    const lastChar = code.slice(-1);
    const altered = code.slice(0, -1) + (lastChar === 'A' ? 'B' : 'A');
    expect(decodeAlbumCode(altered)).toEqual({ ok: false, error: 'checksum' });
  });

  it('round-trips a full album across every shelf', () => {
    const p = defaultProgress();
    p.market.stickers = Object.keys(SHELF_EMOJI_ENGLISH.market);
    p.compass.treasures = Object.keys(SHELF_EMOJI_ENGLISH.compass);
    p.colors.colours = Object.keys(SHELF_EMOJI_ENGLISH.colors);
    p.recipe.dishes = Object.keys(SHELF_EMOJI_ENGLISH.recipe);
    p.station.stamps = Object.keys(SHELF_EMOJI_ENGLISH.station);
    p.detective.badges = Object.keys(SHELF_EMOJI_ENGLISH.detective);
    p.words.badges = Object.keys(SHELF_EMOJI_ENGLISH.words);
    p.garden.flowers = Object.keys(SHELF_EMOJI_ENGLISH.garden);
    p.melody.badges = Object.keys(SHELF_EMOJI_ENGLISH.melody);
    p.balance.badges = Object.keys(SHELF_EMOJI_ENGLISH.balance);
    p.stars.badges = Object.keys(SHELF_EMOJI_ENGLISH.stars);
    p.mosaic.badges = Object.keys(SHELF_EMOJI_ENGLISH.mosaic);

    const expectedTotal = (Object.keys(SHELF_EMOJI_ENGLISH) as RewardShelf[])
      .reduce((sum, shelf) => sum + Object.keys(SHELF_EMOJI_ENGLISH[shelf]).length, 0);

    const code = encodeAlbumCode(p);
    const decoded = decodeAlbumCode(code);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.count).toBe(expectedTotal);
    expect(decoded.stickers.words).toEqual(p.words.badges);
    expect(decoded.stickers.melody).toEqual(p.melody.badges);
    expect(decoded.stickers.mosaic).toEqual(p.mosaic.badges);
  });

  it('merges decoded stickers into current progress without overwriting existing ones or sound setting', () => {
    const saved = defaultProgress();
    saved.compass.treasures = ['👑', '💎'];
    const code = encodeAlbumCode(saved);

    updateProgress((p) => {
      p.settings.sound = false;
      p.market.stickers = ['🍎'];
      p.compass.treasures = ['💎'];
    });

    const res = applyAlbumCode(code);
    expect(res).toEqual({ ok: true, totalLoaded: 2, addedCount: 1 });

    const current = loadProgress();
    expect(current.settings.sound).toBe(false);
    expect(current.market.stickers).toEqual(['🍎']);
    expect(current.compass.treasures).toEqual(['💎', '👑']);
  });

  it('resets stale yesterday stickers before applying an album code on a new day', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-11-23T14:00:00'));
      clearProgress();
      updateProgress((p) => { p.market.stickers = ['🍞']; });

      const saved = defaultProgress();
      saved.market.stickers = ['🍎'];
      const code = encodeAlbumCode(saved);

      vi.setSystemTime(new Date('2026-11-24T10:00:00'));
      const res = applyAlbumCode(code);
      expect(res).toEqual({ ok: true, totalLoaded: 1, addedCount: 1 });
      expect(loadProgress().market.stickers).toEqual(['🍎']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('round-trips LP2- world codes including avatar, mood, quests, unlocked & equipped gear', () => {
    resetProfile();
    const p = defaultProgress();
    p.market.stickers = ['🍎', '🧀'];
    p.garden.flowers = ['🌷', '🌻'];
    const prof = defaultProfile();
    prof.avatar = {
      skinTone: 3,
      hairStyle: 'braids',
      hairColor: 5,
      outfitStyle: 'dress',
      shirtColor: 6,
      pantsColor: 1,
      glasses: true,
      parrotScheme: 2,
    };
    prof.mood = 'evening';
    prof.hasCustomized = true;
    prof.questsCompleted = 4;
    prof.unlockedGear = ['captain-hat', 'bee-wings', 'explorer-hat'];
    prof.equipped = { hat: 'captain-hat', back: 'bee-wings', hand: null, accessory: null };

    const code = encodeWorldCode(p, prof);
    expect(code.startsWith('LP2-')).toBe(true);

    const decoded = decodeWorldCode(code);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok || decoded.version !== 2) return;
    expect(decoded.stickers.market).toEqual(['🍎', '🧀']);
    expect(decoded.stickers.garden).toEqual(['🌷', '🌻']);
    expect(decoded.avatar).toEqual(prof.avatar);
    expect(decoded.mood).toBe('evening');
    expect(decoded.questsCompleted).toBe(4);
    expect(decoded.unlockedGear).toEqual(prof.unlockedGear);
    expect(decoded.equipped).toEqual(prof.equipped);

    clearProgress();
    resetProfile();
    updateProfile((cur) => { cur.unlockedGear = ['artist-beret']; });
    const applied = applyWorldCode(code);
    expect(applied).toEqual({
      ok: true,
      version: 2,
      totalLoaded: 4,
      addedCount: 4,
      addedGearCount: 6,
    });
    expect(loadProfile().unlockedGear).toEqual([
      'artist-beret',
      'captain-hat',
      'bee-wings',
      'explorer-hat',
      'market-apron',
      'flower-crown',
      'star-backpack',
    ]);
    expect(loadProfile().equipped.hat).toBe('captain-hat');
    expect(loadProfile().mood).toBe('evening');

    // Also verifies applyWorldCode accepts legacy LP1- codes and syncs unlocked gear
    const legacyCode = encodeAlbumCode(p);
    clearProgress();
    resetProfile();
    const legacyApplied = applyWorldCode(legacyCode);
    expect(legacyApplied.ok).toBe(true);
    if (legacyApplied.ok) {
      expect(legacyApplied.version).toBe(1);
      expect(legacyApplied.addedCount).toBe(4);
      expect(legacyApplied.addedGearCount).toBeGreaterThanOrEqual(2);
    }
    expect(loadProfile().unlockedGear).toContain('market-apron');
    expect(loadProfile().unlockedGear).toContain('flower-crown');
  });

  it('freezes GEAR_CATALOG order for LP2- backwards compatibility', () => {
    expect(GEAR_CATALOG.map((g) => g.id)).toEqual([
      'market-apron',
      'wicker-basket',
      'merchant-hat',
      'captain-hat',
      'spyglass',
      'compass-belt',
      'artist-beret',
      'rainbow-scarf',
      'paint-wand',
      'chef-hat',
      'wooden-spoon',
      'berry-cape',
      'conductor-cap',
      'train-whistle',
      'pocket-watch',
      'detective-hat',
      'magnifying-glass',
      'sleuth-cape',
      'owl-wizard-hat',
      'magic-quill',
      'spell-book',
      'flower-crown',
      'bee-wings',
      'watering-can',
      'explorer-hat',
      'star-backpack',
      'firefly-lantern',
      'coral-headphones',
      'maraca-wand',
      'shell-cape',
      'builder-helmet',
      'golden-wrench',
      'gear-pack',
      'astro-visor',
      'star-wand',
      'cosmos-cape',
      'mosaic-visor',
      'tile-trowel',
      'turtle-shell-pack',
    ]);
  });

  it('rejects malformed and checksum-corrupted LP2- codes', () => {
    expect(decodeWorldCode('   ')).toEqual({ ok: false, error: 'empty' });
    expect(decodeWorldCode('LP2-!')).toEqual({ ok: false, error: 'format' });
    expect(decodeWorldCode(`LP2-${'A'.repeat(260)}`)).toEqual({ ok: false, error: 'format' });

    const p = defaultProgress();
    const prof = defaultProfile();
    prof.unlockedGear = ['chef-hat'];
    const code = encodeWorldCode(p, prof);
    const last = code.slice(-1);
    const corrupted = code.slice(0, -1) + (last === 'A' ? 'B' : 'A');
    expect(decodeWorldCode(corrupted)).toEqual({ ok: false, error: 'checksum' });
  });

  it('encodes LP2- with zero stickers and safely sanitizes NaN / out-of-range / questsCompleted > 255', () => {
    const empty = defaultProgress();
    const bad = defaultProfile();
    bad.avatar.skinTone = Number.NaN;
    bad.avatar.hairColor = 99.7;
    bad.avatar.shirtColor = -3;
    bad.questsCompleted = 999;

    const code = encodeWorldCode(empty, bad);
    expect(code.startsWith('LP2-')).toBe(true);
    const decoded = decodeWorldCode(code);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok || decoded.version !== 2) return;
    expect(decoded.stickerCount).toBe(0);
    expect(decoded.questsCompleted).toBe(255);
    expect(decoded.avatar.skinTone).toBe(defaultProfile().avatar.skinTone);
    expect(decoded.avatar.hairColor).toBe(defaultProfile().avatar.hairColor);
    expect(decoded.avatar.shirtColor).toBe(defaultProfile().avatar.shirtColor);
  });

  it('preserves existing customized look when merging another LP2- code by default', () => {
    resetProfile();
    updateProfile((cur) => {
      cur.hasCustomized = true;
      cur.mood = 'afternoon';
      cur.avatar.hairStyle = 'curly';
      cur.unlockedGear = ['artist-beret'];
      cur.equipped.hat = 'artist-beret';
    });

    const otherProf = defaultProfile();
    otherProf.hasCustomized = false;
    otherProf.mood = 'evening';
    otherProf.avatar.hairStyle = 'spiky';
    otherProf.unlockedGear = ['chef-hat'];
    otherProf.equipped.hat = 'chef-hat';
    const otherCode = encodeWorldCode(defaultProgress(), otherProf);

    const res = applyWorldCode(otherCode);
    expect(res.ok).toBe(true);
    const after = loadProfile();
    expect(after.hasCustomized).toBe(true);
    expect(after.mood).toBe('afternoon');
    expect(after.avatar.hairStyle).toBe('curly');
    expect(after.equipped.hat).toBe('artist-beret');
    expect(after.unlockedGear).toContain('artist-beret');
    expect(after.unlockedGear).toContain('chef-hat');
  });

  it('decodes a hardcoded legacy v0.2 golden LP2- code snapshot and round-trips expanded catalog', () => {
    const p = defaultProgress();
    p.market.stickers = ['🍎'];
    const prof = defaultProfile();
    prof.avatar.skinTone = 2;
    prof.avatar.hairStyle = 'bob';
    prof.avatar.glasses = true;
    prof.mood = 'afternoon';
    prof.hasCustomized = true;
    prof.questsCompleted = 3;
    prof.unlockedGear = ['market-apron', 'explorer-hat'];
    prof.equipped = { hat: 'explorer-hat', back: null, hand: null, accessory: 'market-apron' };

    // Legacy v0.2 golden code (27 gear, 138 stickers) must still decode identically!
    const legacyGolden = 'LP2-2000-0000-0000-0000-0000-0000-0001-1000-020R-400C-T516-498M-VBA';
    const decodedLegacy = decodeWorldCode(legacyGolden);
    expect(decodedLegacy.ok).toBe(true);
    if (!decodedLegacy.ok || decodedLegacy.version !== 2) return;
    expect(decodedLegacy.stickers.market).toEqual(['🍎']);
    expect(decodedLegacy.avatar.hairStyle).toBe('bob');
    expect(decodedLegacy.avatar.glasses).toBe(true);
    expect(decodedLegacy.mood).toBe('afternoon');
    expect(decodedLegacy.questsCompleted).toBe(3);
    expect(decodedLegacy.unlockedGear).toEqual(['market-apron', 'explorer-hat']);
    expect(decodedLegacy.equipped).toEqual(prof.equipped);

    // Current expanded catalog also round-trips cleanly across all 4 new shelves
    p.melody.badges = ['🎵'];
    p.balance.badges = ['⚖️'];
    p.stars.badges = ['🔭'];
    p.mosaic.badges = ['🧩'];
    prof.unlockedGear = ['market-apron', 'explorer-hat', 'coral-headphones', 'turtle-shell-pack'];
    prof.equipped = { hat: 'coral-headphones', back: 'turtle-shell-pack', hand: null, accessory: 'market-apron' };
    const freshCode = encodeWorldCode(p, prof);
    const decodedFresh = decodeWorldCode(freshCode);
    expect(decodedFresh.ok).toBe(true);
    if (!decodedFresh.ok || decodedFresh.version !== 2) return;
    expect(decodedFresh.stickers.melody).toEqual(['🎵']);
    expect(decodedFresh.stickers.balance).toEqual(['⚖️']);
    expect(decodedFresh.stickers.stars).toEqual(['🔭']);
    expect(decodedFresh.stickers.mosaic).toEqual(['🧩']);
    expect(decodedFresh.equipped).toEqual(prof.equipped);
  });
});
