import { evaluateGearUnlocks, GEAR_BY_ID, type GearId, type GearItem, type GearSlot } from './gear';
import type { Progress } from './storage';

export const PROFILE_KEY = 'linguaplay.profile.v1';

export const SKIN_TONES = [
  '#ffe0c4',
  '#f4c7a1',
  '#e0a87d',
  '#c68652',
  '#9c6137',
  '#6e3f21',
] as const;

export const HAIR_STYLES = [
  'short',
  'bob',
  'long',
  'ponytail',
  'pigtails',
  'braids',
  'curly',
  'spiky',
] as const;
export type HairStyle = (typeof HAIR_STYLES)[number];

export const HAIR_COLORS = [
  '#2c2233',
  '#5d3a23',
  '#a66b38',
  '#f2c14e',
  '#d9534f',
  '#5b3df5',
  '#ff7aa8',
  '#0e9aa7',
] as const;

export const OUTFIT_STYLES = ['tshirt', 'hoodie', 'dress', 'overalls'] as const;
export type OutfitStyle = (typeof OUTFIT_STYLES)[number];

export const CLOTHING_COLORS = [
  '#ffd23f',
  '#5b3df5',
  '#ff6b6b',
  '#17734b',
  '#0e7490',
  '#ff9ecb',
  '#f5a800',
  '#6d28d9',
  '#bdeff7',
  '#ffffff',
] as const;

export const PARROT_SCHEMES = [
  { id: 'tropical', body: '#2f9e44', wing: '#ffd23f', crest: '#ff6b6b', belly: '#52c46c' },
  { id: 'ocean', body: '#0e7490', wing: '#bdeff7', crest: '#ffd23f', belly: '#38bdf8' },
  { id: 'berry', body: '#5b3df5', wing: '#ff9ecb', crest: '#ffd23f', belly: '#8b5cf6' },
  { id: 'coral', body: '#ff6b6b', wing: '#ffd23f', crest: '#5b3df5', belly: '#ff9e7d' },
  { id: 'sun', body: '#f5a800', wing: '#2f9e44', crest: '#0e7490', belly: '#ffd23f' },
] as const;

export const ISLAND_MOODS = ['morning', 'afternoon', 'evening'] as const;
export type IslandMood = (typeof ISLAND_MOODS)[number];

export interface AvatarConfig {
  skinTone: number;
  hairStyle: HairStyle;
  hairColor: number;
  outfitStyle: OutfitStyle;
  shirtColor: number;
  pantsColor: number;
  glasses: boolean;
  parrotScheme: number;
}

export interface EquippedGear {
  hat: GearId | null;
  back: GearId | null;
  hand: GearId | null;
  accessory: GearId | null;
}

export interface PlayerProfile {
  avatar: AvatarConfig;
  equipped: EquippedGear;
  unlockedGear: GearId[];
  questsCompleted: number;
  mood: IslandMood;
  hasCustomized: boolean;
}

let sessionProfile: PlayerProfile | null = null;

export const defaultProfile = (): PlayerProfile => ({
  avatar: {
    skinTone: 1,
    hairStyle: 'ponytail',
    hairColor: 1,
    outfitStyle: 'overalls',
    shirtColor: 2,
    pantsColor: 4,
    glasses: false,
    parrotScheme: 0,
  },
  equipped: {
    hat: null,
    back: null,
    hand: null,
    accessory: null,
  },
  unlockedGear: [],
  questsCompleted: 0,
  mood: 'morning',
  hasCustomized: false,
});

const clampIndex = (value: unknown, max: number, fallback: number): number => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  const n = Math.floor(value);
  return n >= 0 && n < max ? n : fallback;
};

const isGearId = (value: unknown): value is GearId =>
  typeof value === 'string' && Object.hasOwn(GEAR_BY_ID, value);

function sanitizeSlot(slot: GearSlot, value: unknown, unlocked: Set<GearId>): GearId | null {
  if (!isGearId(value)) return null;
  if (!unlocked.has(value)) return null;
  return GEAR_BY_ID[value].slot === slot ? value : null;
}

export function sanitizeProfile(raw: unknown): PlayerProfile {
  const d = defaultProfile();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Record<string, any>;
  const av = r.avatar && typeof r.avatar === 'object' ? (r.avatar as Record<string, unknown>) : {};

  d.avatar = {
    skinTone: clampIndex(av.skinTone, SKIN_TONES.length, d.avatar.skinTone),
    hairStyle: typeof av.hairStyle === 'string' && (HAIR_STYLES as readonly string[]).includes(av.hairStyle)
      ? (av.hairStyle as HairStyle)
      : d.avatar.hairStyle,
    hairColor: clampIndex(av.hairColor, HAIR_COLORS.length, d.avatar.hairColor),
    outfitStyle: typeof av.outfitStyle === 'string' && (OUTFIT_STYLES as readonly string[]).includes(av.outfitStyle)
      ? (av.outfitStyle as OutfitStyle)
      : d.avatar.outfitStyle,
    shirtColor: clampIndex(av.shirtColor, CLOTHING_COLORS.length, d.avatar.shirtColor),
    pantsColor: clampIndex(av.pantsColor, CLOTHING_COLORS.length, d.avatar.pantsColor),
    glasses: typeof av.glasses === 'boolean' ? av.glasses : d.avatar.glasses,
    parrotScheme: clampIndex(av.parrotScheme, PARROT_SCHEMES.length, d.avatar.parrotScheme),
  };

  const unlockedRaw = Array.isArray(r.unlockedGear) ? r.unlockedGear : [];
  d.unlockedGear = [...new Set(unlockedRaw.filter(isGearId))];
  const unlockedSet = new Set(d.unlockedGear);

  const eq = r.equipped && typeof r.equipped === 'object' ? (r.equipped as Record<string, unknown>) : {};
  d.equipped = {
    hat: sanitizeSlot('hat', eq.hat, unlockedSet),
    back: sanitizeSlot('back', eq.back, unlockedSet),
    hand: sanitizeSlot('hand', eq.hand, unlockedSet),
    accessory: sanitizeSlot('accessory', eq.accessory, unlockedSet),
  };

  d.questsCompleted = typeof r.questsCompleted === 'number' && Number.isFinite(r.questsCompleted) && r.questsCompleted >= 0
    ? Math.floor(r.questsCompleted)
    : 0;
  d.mood = typeof r.mood === 'string' && (ISLAND_MOODS as readonly string[]).includes(r.mood)
    ? (r.mood as IslandMood)
    : d.mood;
  d.hasCustomized = r.hasCustomized === true;
  return d;
}

export function loadProfile(): PlayerProfile {
  if (sessionProfile) return sanitizeProfile(sessionProfile);
  try {
    const text = localStorage.getItem(PROFILE_KEY);
    if (!text) {
      sessionProfile = defaultProfile();
    } else {
      sessionProfile = sanitizeProfile(JSON.parse(text));
    }
  } catch {
    sessionProfile = defaultProfile();
  }
  return sanitizeProfile(sessionProfile);
}

export function saveProfile(profile: PlayerProfile): void {
  const clean = sanitizeProfile(profile);
  sessionProfile = clean;
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(clean));
  } catch {
    /* private browsing or quota error; keep in memory */
  }
}

export function updateProfile(fn: (profile: PlayerProfile) => void): PlayerProfile {
  const next = loadProfile();
  fn(next);
  saveProfile(next);
  return sanitizeProfile(sessionProfile!);
}

/** Checks progress & quest count for newly unlocked 3D gear, persists them, and returns the new items. */
export function syncGearUnlocks(progress: Progress): GearItem[] {
  const current = loadProfile();
  const newIds = evaluateGearUnlocks(progress, current.questsCompleted, current.unlockedGear);
  if (newIds.length === 0) return [];
  updateProfile((p) => {
    const merged = new Set<GearId>(p.unlockedGear);
    for (const id of newIds) merged.add(id);
    p.unlockedGear = [...merged];
  });
  return newIds.map((id) => GEAR_BY_ID[id]);
}

export function resetProfile(): PlayerProfile {
  sessionProfile = defaultProfile();
  try {
    localStorage.removeItem(PROFILE_KEY);
  } catch {
    /* ignore */
  }
  return sanitizeProfile(sessionProfile);
}
