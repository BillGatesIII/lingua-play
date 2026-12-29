import { GEAR_BY_ID, GEAR_CATALOG, type GearId } from './gear';
import {
  CLOTHING_COLORS,
  HAIR_COLORS,
  HAIR_STYLES,
  ISLAND_MOODS,
  OUTFIT_STYLES,
  PARROT_SCHEMES,
  sanitizeProfile,
  SKIN_TONES,
  syncGearUnlocks,
  updateProfile,
  type EquippedGear,
  type IslandMood,
  type PlayerProfile,
} from './profile';
import { SHELF_EMOJI_ENGLISH, type RewardShelf } from './rewards';
import { updateProgress, type Progress } from './storage';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const PREFIX = 'LP1';
const WORLD_PREFIX = 'LP2';
const CHECKSUM_MOD = 1024; // 2 base32 chars (10 bits)
const MAX_RAW_INPUT_LENGTH = 256;

const SHELF_ORDER: readonly RewardShelf[] = [
  'market',
  'compass',
  'colors',
  'recipe',
  'station',
  'detective',
  'words',
  'garden',
  'melody',
  'balance',
  'stars',
  'mosaic',
];

interface CatalogEntry {
  shelf: RewardShelf;
  emoji: string;
}

const CATALOG: readonly CatalogEntry[] = SHELF_ORDER.flatMap((shelf) =>
  Object.keys(SHELF_EMOJI_ENGLISH[shelf]).map((emoji) => ({ shelf, emoji })),
);

const INDEX_BY_KEY = new Map<string, number>(
  CATALOG.map((entry, idx) => [`${entry.shelf}:${entry.emoji}`, idx]),
);
const MAX_PAYLOAD_CHARS = Math.ceil(CATALOG.length / 5);

function shelfItems(p: Progress, shelf: RewardShelf): string[] {
  switch (shelf) {
    case 'market': return p.market.stickers;
    case 'compass': return p.compass.treasures;
    case 'colors': return p.colors.colours;
    case 'recipe': return p.recipe.dishes;
    case 'station': return p.station.stamps;
    case 'detective': return p.detective.badges;
    case 'words': return p.words.badges;
    case 'garden': return p.garden.flowers;
    case 'melody': return p.melody.badges;
    case 'balance': return p.balance.badges;
    case 'stars': return p.stars.badges;
    case 'mosaic': return p.mosaic.badges;
  }
}

function setShelfItems(p: Progress, shelf: RewardShelf, items: string[]): void {
  switch (shelf) {
    case 'market': p.market.stickers = items; break;
    case 'compass': p.compass.treasures = items; break;
    case 'colors': p.colors.colours = items; break;
    case 'recipe': p.recipe.dishes = items; break;
    case 'station': p.station.stamps = items; break;
    case 'detective': p.detective.badges = items; break;
    case 'words': p.words.badges = items; break;
    case 'garden': p.garden.flowers = items; break;
    case 'melody': p.melody.badges = items; break;
    case 'balance': p.balance.badges = items; break;
    case 'stars': p.stars.badges = items; break;
    case 'mosaic': p.mosaic.badges = items; break;
  }
}

function checksumChars(payload: string): string {
  let hash = 2166136261;
  for (let i = 0; i < payload.length; i++) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  const value = hash % CHECKSUM_MOD;
  return ALPHABET[(value >> 5) & 31] + ALPHABET[value & 31];
}

function encodeBigIntBase32(value: bigint): string {
  if (value === 0n) return ALPHABET[0];
  let n = value;
  let out = '';
  while (n > 0n) {
    out = ALPHABET[Number(n & 31n)] + out;
    n >>= 5n;
  }
  return out;
}

function decodeBigIntBase32(str: string): bigint | null {
  let out = 0n;
  for (const ch of str) {
    const idx = ALPHABET.indexOf(ch);
    if (idx < 0) return null;
    out = (out << 5n) | BigInt(idx);
  }
  return out;
}

function groupCode(body: string): string {
  const chunks = body.match(/.{1,4}/g) ?? [body];
  return `${PREFIX}-${chunks.join('-')}`;
}

/** Encodes all collected stickers in `progress` into a short, typo-checked shareable code. */
export function encodeAlbumCode(progress: Progress): string {
  let mask = 0n;
  for (const shelf of SHELF_ORDER) {
    for (const emoji of shelfItems(progress, shelf)) {
      const idx = INDEX_BY_KEY.get(`${shelf}:${emoji}`);
      if (idx !== undefined) {
        mask |= 1n << BigInt(idx);
      }
    }
  }
  if (mask === 0n) return '';
  const payload = encodeBigIntBase32(mask);
  const check = checksumChars(payload);
  return groupCode(payload + check);
}

export type DecodeAlbumResult =
  | { ok: true; stickers: Record<RewardShelf, string[]>; count: number }
  | { ok: false; error: 'empty' | 'format' | 'checksum' };

/** Decodes and validates an album code back into per-shelf reward emojis. */
export function decodeAlbumCode(raw: string): DecodeAlbumResult {
  if (typeof raw !== 'string') return { ok: false, error: 'format' };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: 'empty' };
  if (trimmed.length > MAX_RAW_INPUT_LENGTH) return { ok: false, error: 'format' };

  const cleaned = trimmed
    .normalize('NFKC')
    .toUpperCase()
    .replace(/[\s\-\u2010-\u2015\u2212\u200B-\u200D\uFEFF]+/g, '');
  if (!cleaned) return { ok: false, error: 'empty' };
  if (!/^LP[1IL]/.test(cleaned)) return { ok: false, error: 'format' };

  const body = cleaned
    .slice(PREFIX.length)
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');

  if (body.length < 3 || body.length > MAX_PAYLOAD_CHARS + 2) {
    return { ok: false, error: 'format' };
  }
  const payload = body.slice(0, -2);
  const givenCheck = body.slice(-2);

  for (const ch of body) {
    if (!ALPHABET.includes(ch)) return { ok: false, error: 'format' };
  }
  if (checksumChars(payload) !== givenCheck) {
    return { ok: false, error: 'checksum' };
  }

  const mask = decodeBigIntBase32(payload);
  if (mask === null || mask === 0n) return { ok: false, error: 'format' };
  if (payload !== encodeBigIntBase32(mask)) return { ok: false, error: 'format' };
  if (mask >= (1n << BigInt(CATALOG.length))) return { ok: false, error: 'format' };

  const stickers: Record<RewardShelf, string[]> = {
    market: [],
    compass: [],
    colors: [],
    recipe: [],
    station: [],
    detective: [],
    words: [],
    garden: [],
    melody: [],
    balance: [],
    stars: [],
    mosaic: [],
  };

  let count = 0;
  for (let i = 0; i < CATALOG.length; i++) {
    if ((mask & (1n << BigInt(i))) !== 0n) {
      const entry = CATALOG[i];
      stickers[entry.shelf].push(entry.emoji);
      count += 1;
    }
  }

  return { ok: true, stickers, count };
}

export type ApplyAlbumCodeResult =
  | { ok: true; totalLoaded: number; addedCount: number }
  | { ok: false; error: 'empty' | 'format' | 'checksum' };

/** Decodes an album code and merges its stickers into the current progress without losing existing ones. */
export function applyAlbumCode(raw: string): ApplyAlbumCodeResult {
  const decoded = decodeAlbumCode(raw);
  if (!decoded.ok) return decoded;

  let addedCount = 0;
  updateProgress((p) => {
    for (const shelf of SHELF_ORDER) {
      const existing = shelfItems(p, shelf);
      const merged = [...existing];
      for (const emoji of decoded.stickers[shelf]) {
        if (!merged.includes(emoji)) {
          merged.push(emoji);
          addedCount += 1;
        }
      }
      setShelfItems(p, shelf, merged);
    }
  });

  return { ok: true, totalLoaded: decoded.count, addedCount };
}

/* ---------- LP2- World Code (stickers + avatar + unlocked gear + mood) ---------- */

const GEAR_INDEX_BY_ID = new Map<GearId, number>(
  GEAR_CATALOG.map((item, idx) => [item.id, idx]),
);

const WORLD_HEADER_BITS = {
  gearLen: 6,
  catalogLen: 8,
} as const;

const WORLD_HEADER_TOTAL = WORLD_HEADER_BITS.gearLen + WORLD_HEADER_BITS.catalogLen;

const WORLD_FIELD_BITS = {
  skinTone: 4,
  hairStyle: 4,
  hairColor: 4,
  outfitStyle: 3,
  shirtColor: 4,
  pantsColor: 4,
  glasses: 1,
  parrotScheme: 3,
  mood: 2,
  hasCustomized: 1,
  equippedSlot: 6,
  questsCompleted: 8,
} as const;

const FIXED_WORLD_BITS =
  WORLD_FIELD_BITS.skinTone
  + WORLD_FIELD_BITS.hairStyle
  + WORLD_FIELD_BITS.hairColor
  + WORLD_FIELD_BITS.outfitStyle
  + WORLD_FIELD_BITS.shirtColor
  + WORLD_FIELD_BITS.pantsColor
  + WORLD_FIELD_BITS.glasses
  + WORLD_FIELD_BITS.parrotScheme
  + WORLD_FIELD_BITS.mood
  + WORLD_FIELD_BITS.hasCustomized
  + WORLD_FIELD_BITS.equippedSlot * 4
  + WORLD_FIELD_BITS.questsCompleted;

const MAX_WORLD_PAYLOAD_CHARS = Math.ceil((WORLD_HEADER_TOTAL + FIXED_WORLD_BITS + 63 + 255 + 1) / 5);

function groupWithPrefix(prefix: string, body: string): string {
  const chunks = body.match(/.{1,4}/g) ?? [body];
  return `${prefix}-${chunks.join('-')}`;
}

function encodeGearSlotIndex(id: GearId | null): number {
  if (!id) return 0;
  const idx = GEAR_INDEX_BY_ID.get(id);
  return idx === undefined ? 0 : idx + 1;
}

function decodeGearSlotIndex(index: number): GearId | null {
  if (index <= 0 || index > GEAR_CATALOG.length) return null;
  return GEAR_CATALOG[index - 1].id;
}

/** Encodes stickers, avatar look, unlocked gear, equipped gear, quests count, and island mood into an LP2- code. */
export function encodeWorldCode(progress: Progress, profile: PlayerProfile): string {
  const clean = sanitizeProfile(profile);
  const gearLen = GEAR_CATALOG.length;
  const catalogLen = CATALOG.length;
  let packed = 0n;
  let shift = 0n;
  const writeBits = (val: bigint | number, bits: number) => {
    const mask = (1n << BigInt(bits)) - 1n;
    packed |= (BigInt(val) & mask) << shift;
    shift += BigInt(bits);
  };

  // Header stores catalog sizes so future additions stay backwards-compatible.
  writeBits(gearLen, WORLD_HEADER_BITS.gearLen);
  writeBits(catalogLen, WORLD_HEADER_BITS.catalogLen);

  writeBits(clean.avatar.skinTone, WORLD_FIELD_BITS.skinTone);
  writeBits(Math.max(0, HAIR_STYLES.indexOf(clean.avatar.hairStyle)), WORLD_FIELD_BITS.hairStyle);
  writeBits(clean.avatar.hairColor, WORLD_FIELD_BITS.hairColor);
  writeBits(Math.max(0, OUTFIT_STYLES.indexOf(clean.avatar.outfitStyle)), WORLD_FIELD_BITS.outfitStyle);
  writeBits(clean.avatar.shirtColor, WORLD_FIELD_BITS.shirtColor);
  writeBits(clean.avatar.pantsColor, WORLD_FIELD_BITS.pantsColor);
  writeBits(clean.avatar.glasses ? 1 : 0, WORLD_FIELD_BITS.glasses);
  writeBits(clean.avatar.parrotScheme, WORLD_FIELD_BITS.parrotScheme);
  writeBits(Math.max(0, ISLAND_MOODS.indexOf(clean.mood)), WORLD_FIELD_BITS.mood);
  writeBits(clean.hasCustomized ? 1 : 0, WORLD_FIELD_BITS.hasCustomized);

  writeBits(encodeGearSlotIndex(clean.equipped.hat), WORLD_FIELD_BITS.equippedSlot);
  writeBits(encodeGearSlotIndex(clean.equipped.back), WORLD_FIELD_BITS.equippedSlot);
  writeBits(encodeGearSlotIndex(clean.equipped.hand), WORLD_FIELD_BITS.equippedSlot);
  writeBits(encodeGearSlotIndex(clean.equipped.accessory), WORLD_FIELD_BITS.equippedSlot);
  writeBits(Math.min(255, Math.max(0, Math.floor(clean.questsCompleted))), WORLD_FIELD_BITS.questsCompleted);

  let gearMask = 0n;
  for (const id of clean.unlockedGear) {
    const idx = GEAR_INDEX_BY_ID.get(id);
    if (idx !== undefined) gearMask |= 1n << BigInt(idx);
  }
  writeBits(gearMask, gearLen);

  let stickerMask = 0n;
  for (const shelf of SHELF_ORDER) {
    for (const emoji of shelfItems(progress, shelf)) {
      const idx = INDEX_BY_KEY.get(`${shelf}:${emoji}`);
      if (idx !== undefined) stickerMask |= 1n << BigInt(idx);
    }
  }
  writeBits(stickerMask, catalogLen);

  // Leading sentinel bit prevents collapsing zero fields and guarantees exact version length range.
  packed |= 1n << shift;

  const payload = encodeBigIntBase32(packed);
  const check = checksumChars(payload);
  return groupWithPrefix(WORLD_PREFIX, payload + check);
}

export type DecodeWorldResult =
  | {
      ok: true;
      version: 2;
      stickers: Record<RewardShelf, string[]>;
      stickerCount: number;
      avatar: PlayerProfile['avatar'];
      equipped: EquippedGear;
      unlockedGear: GearId[];
      questsCompleted: number;
      mood: IslandMood;
      hasCustomized: boolean;
    }
  | {
      ok: true;
      version: 1;
      stickers: Record<RewardShelf, string[]>;
      stickerCount: number;
    }
  | { ok: false; error: 'empty' | 'format' | 'checksum' };

/** Decodes either an LP2- world code or a legacy LP1- album code. */
export function decodeWorldCode(raw: string): DecodeWorldResult {
  if (typeof raw !== 'string') return { ok: false, error: 'format' };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: 'empty' };
  if (trimmed.length > MAX_RAW_INPUT_LENGTH) return { ok: false, error: 'format' };

  const cleaned = trimmed
    .normalize('NFKC')
    .toUpperCase()
    .replace(/[\s\-\u2010-\u2015\u2212\u200B-\u200D\uFEFF]+/g, '');
  if (!cleaned) return { ok: false, error: 'empty' };

  if (/^LP[1IL]/.test(cleaned)) {
    const legacy = decodeAlbumCode(raw);
    if (!legacy.ok) return legacy;
    return {
      ok: true,
      version: 1,
      stickers: legacy.stickers,
      stickerCount: legacy.count,
    };
  }

  if (!cleaned.startsWith('LP2')) return { ok: false, error: 'format' };
  const body = cleaned
    .slice(WORLD_PREFIX.length)
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');

  if (body.length < 3 || body.length > MAX_WORLD_PAYLOAD_CHARS + 2) {
    return { ok: false, error: 'format' };
  }
  const payload = body.slice(0, -2);
  const givenCheck = body.slice(-2);
  for (const ch of body) {
    if (!ALPHABET.includes(ch)) return { ok: false, error: 'format' };
  }
  if (checksumChars(payload) !== givenCheck) {
    return { ok: false, error: 'checksum' };
  }

  const packed = decodeBigIntBase32(payload);
  if (packed === null) return { ok: false, error: 'format' };
  if (payload !== encodeBigIntBase32(packed)) return { ok: false, error: 'format' };

  const headerGearMask = (1n << BigInt(WORLD_HEADER_BITS.gearLen)) - 1n;
  const headerCatalogMask = (1n << BigInt(WORLD_HEADER_BITS.catalogLen)) - 1n;
  const gearLen = Number(packed & headerGearMask);
  const catalogLen = Number((packed >> BigInt(WORLD_HEADER_BITS.gearLen)) & headerCatalogMask);
  const expectedBits = WORLD_HEADER_TOTAL + FIXED_WORLD_BITS + gearLen + catalogLen;
  const sentinelBit = 1n << BigInt(expectedBits);
  if (packed < sentinelBit || packed >= sentinelBit << 1n) {
    return { ok: false, error: 'format' };
  }

  let cursor = (packed & (sentinelBit - 1n)) >> BigInt(WORLD_HEADER_TOTAL);
  const readBits = (bits: number): bigint => {
    const mask = (1n << BigInt(bits)) - 1n;
    const out = cursor & mask;
    cursor >>= BigInt(bits);
    return out;
  };

  const skinTone = Math.min(SKIN_TONES.length - 1, Number(readBits(WORLD_FIELD_BITS.skinTone)));
  const hairStyleIdx = Number(readBits(WORLD_FIELD_BITS.hairStyle));
  const hairColor = Math.min(HAIR_COLORS.length - 1, Number(readBits(WORLD_FIELD_BITS.hairColor)));
  const outfitIdx = Number(readBits(WORLD_FIELD_BITS.outfitStyle));
  const shirtColor = Math.min(CLOTHING_COLORS.length - 1, Number(readBits(WORLD_FIELD_BITS.shirtColor)));
  const pantsColor = Math.min(CLOTHING_COLORS.length - 1, Number(readBits(WORLD_FIELD_BITS.pantsColor)));
  const glasses = readBits(WORLD_FIELD_BITS.glasses) === 1n;
  const parrotScheme = Math.min(PARROT_SCHEMES.length - 1, Number(readBits(WORLD_FIELD_BITS.parrotScheme)));
  const moodIdx = Number(readBits(WORLD_FIELD_BITS.mood));
  const hasCustomized = readBits(WORLD_FIELD_BITS.hasCustomized) === 1n;

  const rawHat = decodeGearSlotIndex(Number(readBits(WORLD_FIELD_BITS.equippedSlot)));
  const rawBack = decodeGearSlotIndex(Number(readBits(WORLD_FIELD_BITS.equippedSlot)));
  const rawHand = decodeGearSlotIndex(Number(readBits(WORLD_FIELD_BITS.equippedSlot)));
  const rawAccessory = decodeGearSlotIndex(Number(readBits(WORLD_FIELD_BITS.equippedSlot)));
  const questsCompleted = Number(readBits(WORLD_FIELD_BITS.questsCompleted));

  const gearMask = readBits(gearLen);
  const unlockedGear: GearId[] = [];
  const gearDecodeCount = Math.min(gearLen, GEAR_CATALOG.length);
  for (let i = 0; i < gearDecodeCount; i++) {
    if ((gearMask & (1n << BigInt(i))) !== 0n) {
      unlockedGear.push(GEAR_CATALOG[i].id);
    }
  }
  const unlockedSet = new Set(unlockedGear);

  const validSlot = (slot: keyof EquippedGear, id: GearId | null): GearId | null =>
    id && unlockedSet.has(id) && GEAR_BY_ID[id].slot === slot ? id : null;

  const stickerMask = readBits(catalogLen);
  const stickers: Record<RewardShelf, string[]> = {
    market: [],
    compass: [],
    colors: [],
    recipe: [],
    station: [],
    detective: [],
    words: [],
    garden: [],
    melody: [],
    balance: [],
    stars: [],
    mosaic: [],
  };
  let stickerCount = 0;
  const stickerDecodeCount = Math.min(catalogLen, CATALOG.length);
  for (let i = 0; i < stickerDecodeCount; i++) {
    if ((stickerMask & (1n << BigInt(i))) !== 0n) {
      const entry = CATALOG[i];
      stickers[entry.shelf].push(entry.emoji);
      stickerCount += 1;
    }
  }

  return {
    ok: true,
    version: 2,
    stickers,
    stickerCount,
    avatar: {
      skinTone,
      hairStyle: HAIR_STYLES[Math.min(HAIR_STYLES.length - 1, hairStyleIdx)],
      hairColor,
      outfitStyle: OUTFIT_STYLES[Math.min(OUTFIT_STYLES.length - 1, outfitIdx)],
      shirtColor,
      pantsColor,
      glasses,
      parrotScheme,
    },
    equipped: {
      hat: validSlot('hat', rawHat),
      back: validSlot('back', rawBack),
      hand: validSlot('hand', rawHand),
      accessory: validSlot('accessory', rawAccessory),
    },
    unlockedGear,
    questsCompleted,
    mood: ISLAND_MOODS[Math.min(ISLAND_MOODS.length - 1, moodIdx)],
    hasCustomized,
  };
}

export type ApplyWorldCodeResult =
  | {
      ok: true;
      version: 1 | 2;
      totalLoaded: number;
      addedCount: number;
      addedGearCount: number;
    }
  | { ok: false; error: 'empty' | 'format' | 'checksum' };

export interface ApplyWorldCodeOptions {
  /** When true, replaces the current avatar appearance, mood, and equipped gear with the code's values. */
  overwriteLook?: boolean;
}

/** Applies either an LP2- world code or an LP1- album code, merging stickers & gear safely. */
export function applyWorldCode(raw: string, options: ApplyWorldCodeOptions = {}): ApplyWorldCodeResult {
  const decoded = decodeWorldCode(raw);
  if (!decoded.ok) return decoded;

  let addedCount = 0;
  const updatedProgress = updateProgress((p) => {
    for (const shelf of SHELF_ORDER) {
      const existing = shelfItems(p, shelf);
      const merged = [...existing];
      for (const emoji of decoded.stickers[shelf]) {
        if (!merged.includes(emoji)) {
          merged.push(emoji);
          addedCount += 1;
        }
      }
      setShelfItems(p, shelf, merged);
    }
  });

  if (decoded.version === 1) {
    const synced = syncGearUnlocks(updatedProgress);
    return { ok: true, version: 1, totalLoaded: decoded.stickerCount, addedCount, addedGearCount: synced.length };
  }

  let addedGearCount = 0;
  updateProfile((prof) => {
    const adoptLook = Boolean(options.overwriteLook) || (!prof.hasCustomized && decoded.hasCustomized);
    prof.hasCustomized = prof.hasCustomized || decoded.hasCustomized;
    prof.questsCompleted = Math.max(prof.questsCompleted, decoded.questsCompleted);
    const mergedGear = new Set<GearId>(prof.unlockedGear);
    for (const id of decoded.unlockedGear) {
      if (!mergedGear.has(id)) {
        mergedGear.add(id);
        addedGearCount += 1;
      }
    }
    prof.unlockedGear = [...mergedGear];
    if (adoptLook) {
      prof.avatar = { ...decoded.avatar };
      prof.mood = decoded.mood;
      prof.equipped = { ...decoded.equipped };
    }
  });
  const synced = syncGearUnlocks(updatedProgress);
  addedGearCount += synced.length;

  return {
    ok: true,
    version: 2,
    totalLoaded: decoded.stickerCount,
    addedCount,
    addedGearCount,
  };
}
