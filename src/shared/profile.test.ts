import { beforeEach, describe, expect, it } from 'vitest';
import {
  defaultProfile,
  loadProfile,
  PROFILE_KEY,
  resetProfile,
  sanitizeProfile,
  syncGearUnlocks,
  updateProfile,
} from './profile';
import { defaultProgress } from './storage';

describe('player profile', () => {
  beforeEach(() => {
    localStorage.clear();
    resetProfile();
  });

  it('returns default profile when empty or corrupt', () => {
    expect(loadProfile()).toEqual(defaultProfile());
    localStorage.setItem(PROFILE_KEY, '{broken');
    resetProfile();
    localStorage.setItem(PROFILE_KEY, '{broken');
    expect(loadProfile()).toEqual(defaultProfile());
  });

  it('sanitizes invalid indices, locked equipped gear, and wrong slots', () => {
    const cleaned = sanitizeProfile({
      avatar: {
        skinTone: 99,
        hairStyle: 'mohawk',
        hairColor: -2,
        outfitStyle: 'spacesuit',
        shirtColor: 3.9,
        pantsColor: 'blue',
        glasses: 'yes',
        parrotScheme: 100,
      },
      unlockedGear: ['captain-hat', 'not-real', 'captain-hat'],
      equipped: {
        hat: 'captain-hat',
        back: 'bee-wings', // locked
        hand: 'captain-hat', // wrong slot
        accessory: 42,
      },
      questsCompleted: -5,
      mood: 'midnight',
      hasCustomized: 'true',
    });

    expect(cleaned.avatar.hairStyle).toBe(defaultProfile().avatar.hairStyle);
    expect(cleaned.avatar.shirtColor).toBe(3);
    expect(cleaned.avatar.glasses).toBe(false);
    expect(cleaned.unlockedGear).toEqual(['captain-hat']);
    expect(cleaned.equipped).toEqual({
      hat: 'captain-hat',
      back: null,
      hand: null,
      accessory: null,
    });
    expect(cleaned.questsCompleted).toBe(0);
    expect(cleaned.mood).toBe('morning');
    expect(cleaned.hasCustomized).toBe(false);
  });

  it('persists customization and unlocks new gear via syncGearUnlocks', () => {
    updateProfile((p) => {
      p.avatar.hairStyle = 'braids';
      p.avatar.glasses = true;
      p.mood = 'evening';
      p.questsCompleted = 1;
    });
    const loaded = loadProfile();
    expect(loaded.avatar.hairStyle).toBe('braids');
    expect(loaded.avatar.glasses).toBe(true);
    expect(loaded.mood).toBe('evening');

    const progress = defaultProgress();
    progress.garden.flowers = ['🌷', '🌻', '🌼'];
    const unlocked = syncGearUnlocks(progress);
    expect(unlocked.map((item) => item.id)).toEqual([
      'flower-crown',
      'bee-wings',
      'explorer-hat',
    ]);
    expect(syncGearUnlocks(progress)).toEqual([]);
  });
});
