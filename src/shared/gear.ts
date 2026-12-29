import type { Bi } from './i18n';
import type { RewardShelf } from './rewards';
import type { Progress } from './storage';

export type GearSlot = 'hat' | 'back' | 'hand' | 'accessory';
export type GearFlair = 'sparkleJump' | 'flutterJump' | 'whistleToot';

export type GearId =
  // Market Quest
  | 'market-apron'
  | 'wicker-basket'
  | 'merchant-hat'
  // Compass Island
  | 'captain-hat'
  | 'spyglass'
  | 'compass-belt'
  // Color Chameleon
  | 'artist-beret'
  | 'rainbow-scarf'
  | 'paint-wand'
  // Recipe Lab
  | 'chef-hat'
  | 'wooden-spoon'
  | 'berry-cape'
  // Train Station
  | 'conductor-cap'
  | 'train-whistle'
  | 'pocket-watch'
  // Mystery Detective
  | 'detective-hat'
  | 'magnifying-glass'
  | 'sleuth-cape'
  // Word Workshop
  | 'owl-wizard-hat'
  | 'magic-quill'
  | 'spell-book'
  // Bloom Garden
  | 'flower-crown'
  | 'bee-wings'
  | 'watering-can'
  // Dynamic World Quests
  | 'explorer-hat'
  | 'star-backpack'
  | 'firefly-lantern'
  // Melody Reef
  | 'coral-headphones'
  | 'maraca-wand'
  | 'shell-cape'
  // Balance Workshop
  | 'builder-helmet'
  | 'golden-wrench'
  | 'gear-pack'
  // Star Observatory
  | 'astro-visor'
  | 'star-wand'
  | 'cosmos-cape'
  // Mosaic Patio
  | 'mosaic-visor'
  | 'tile-trowel'
  | 'turtle-shell-pack';

export type GearUnlockSource = RewardShelf | 'quests';

export interface GearItem {
  id: GearId;
  slot: GearSlot;
  emoji: string;
  name: Bi;
  source: GearUnlockSource;
  requiredCount: number;
  primaryColor: string;
  accentColor: string;
  flair?: GearFlair;
}

/** Fixed order catalog (39 items). Existing prefix order is frozen for LP2- bitmask compatibility. */
export const GEAR_CATALOG: readonly GearItem[] = [
  // Market Quest
  {
    id: 'market-apron',
    slot: 'accessory',
    emoji: '🧺',
    name: { es: 'Delantal del mercado', en: 'market apron' },
    source: 'market',
    requiredCount: 1,
    primaryColor: '#ffd23f',
    accentColor: '#ff6b6b',
  },
  {
    id: 'wicker-basket',
    slot: 'back',
    emoji: '🛍️',
    name: { es: 'Cesta de mimbre', en: 'wicker basket' },
    source: 'market',
    requiredCount: 3,
    primaryColor: '#c98e4c',
    accentColor: '#ff6b6b',
  },
  {
    id: 'merchant-hat',
    slot: 'hat',
    emoji: '👒',
    name: { es: 'Sombrero mercader', en: 'merchant hat' },
    source: 'market',
    requiredCount: 5,
    primaryColor: '#f5c469',
    accentColor: '#17734b',
  },
  // Compass Island
  {
    id: 'captain-hat',
    slot: 'hat',
    emoji: '🏴‍☠️',
    name: { es: 'Gorro de capitán', en: 'captain hat' },
    source: 'compass',
    requiredCount: 1,
    primaryColor: '#1f1b3d',
    accentColor: '#ffd23f',
  },
  {
    id: 'spyglass',
    slot: 'hand',
    emoji: '🔭',
    name: { es: 'Catalejo dorado', en: 'golden spyglass' },
    source: 'compass',
    requiredCount: 3,
    primaryColor: '#f5a800',
    accentColor: '#0e7490',
  },
  {
    id: 'compass-belt',
    slot: 'accessory',
    emoji: '🧭',
    name: { es: 'Brújula del cinturón', en: 'belt compass' },
    source: 'compass',
    requiredCount: 5,
    primaryColor: '#0e7490',
    accentColor: '#ffd23f',
  },
  // Color Chameleon
  {
    id: 'artist-beret',
    slot: 'hat',
    emoji: '🎨',
    name: { es: 'Boina de artista', en: 'artist beret' },
    source: 'colors',
    requiredCount: 1,
    primaryColor: '#5b3df5',
    accentColor: '#ff6b6b',
  },
  {
    id: 'rainbow-scarf',
    slot: 'accessory',
    emoji: '🌈',
    name: { es: 'Bufanda arcoíris', en: 'rainbow scarf' },
    source: 'colors',
    requiredCount: 3,
    primaryColor: '#ff6b6b',
    accentColor: '#ffd23f',
  },
  {
    id: 'paint-wand',
    slot: 'hand',
    emoji: '🖌️',
    name: { es: 'Pincel mágico', en: 'magic paintbrush' },
    source: 'colors',
    requiredCount: 5,
    primaryColor: '#c98e4c',
    accentColor: '#5b3df5',
    flair: 'sparkleJump',
  },
  // Recipe Lab
  {
    id: 'chef-hat',
    slot: 'hat',
    emoji: '👨‍🍳',
    name: { es: 'Gorro de chef', en: 'chef hat' },
    source: 'recipe',
    requiredCount: 1,
    primaryColor: '#ffffff',
    accentColor: '#ff6b6b',
  },
  {
    id: 'wooden-spoon',
    slot: 'back',
    emoji: '🥄',
    name: { es: 'Cuchara gigante', en: 'giant wooden spoon' },
    source: 'recipe',
    requiredCount: 3,
    primaryColor: '#c98e4c',
    accentColor: '#f5a800',
  },
  {
    id: 'berry-cape',
    slot: 'back',
    emoji: '🍓',
    name: { es: 'Capa de fresa', en: 'strawberry cape' },
    source: 'recipe',
    requiredCount: 5,
    primaryColor: '#ff6b6b',
    accentColor: '#17734b',
  },
  // Train Station
  {
    id: 'conductor-cap',
    slot: 'hat',
    emoji: '🚂',
    name: { es: 'Gorra de revisor', en: 'conductor cap' },
    source: 'station',
    requiredCount: 1,
    primaryColor: '#0e7490',
    accentColor: '#ffd23f',
  },
  {
    id: 'train-whistle',
    slot: 'hand',
    emoji: '📯',
    name: { es: 'Silbato del tren', en: 'train whistle' },
    source: 'station',
    requiredCount: 3,
    primaryColor: '#f5a800',
    accentColor: '#5b3df5',
    flair: 'whistleToot',
  },
  {
    id: 'pocket-watch',
    slot: 'accessory',
    emoji: '⏱️',
    name: { es: 'Reloj de bolsillo', en: 'pocket watch' },
    source: 'station',
    requiredCount: 5,
    primaryColor: '#ffd23f',
    accentColor: '#1f1b3d',
  },
  // Mystery Detective
  {
    id: 'detective-hat',
    slot: 'hat',
    emoji: '🕵️',
    name: { es: 'Sombrero detective', en: 'detective hat' },
    source: 'detective',
    requiredCount: 1,
    primaryColor: '#a67b5b',
    accentColor: '#1f1b3d',
  },
  {
    id: 'magnifying-glass',
    slot: 'hand',
    emoji: '🔎',
    name: { es: 'Lupa de pistas', en: 'magnifying glass' },
    source: 'detective',
    requiredCount: 3,
    primaryColor: '#bdeff7',
    accentColor: '#8d5b34',
  },
  {
    id: 'sleuth-cape',
    slot: 'back',
    emoji: '🧥',
    name: { es: 'Capa misteriosa', en: 'mystery cape' },
    source: 'detective',
    requiredCount: 5,
    primaryColor: '#4a4570',
    accentColor: '#ffd23f',
  },
  // Word Workshop
  {
    id: 'owl-wizard-hat',
    slot: 'hat',
    emoji: '🦉',
    name: { es: 'Gorro sabio del búho', en: 'owl wizard hat' },
    source: 'words',
    requiredCount: 1,
    primaryColor: '#5b3df5',
    accentColor: '#ffd23f',
  },
  {
    id: 'magic-quill',
    slot: 'hand',
    emoji: '🪶',
    name: { es: 'Pluma mágica', en: 'magic quill' },
    source: 'words',
    requiredCount: 3,
    primaryColor: '#fffaf0',
    accentColor: '#0e7490',
  },
  {
    id: 'spell-book',
    slot: 'back',
    emoji: '📚',
    name: { es: 'Libro de palabras', en: 'book of words' },
    source: 'words',
    requiredCount: 5,
    primaryColor: '#6d28d9',
    accentColor: '#ffd23f',
  },
  // Bloom Garden
  {
    id: 'flower-crown',
    slot: 'hat',
    emoji: '🌸',
    name: { es: 'Corona de flores', en: 'flower crown' },
    source: 'garden',
    requiredCount: 1,
    primaryColor: '#ff9ecb',
    accentColor: '#ffd23f',
  },
  {
    id: 'bee-wings',
    slot: 'back',
    emoji: '🐝',
    name: { es: 'Alas de abeja', en: 'bee wings' },
    source: 'garden',
    requiredCount: 3,
    primaryColor: '#bdeff7',
    accentColor: '#ffd23f',
    flair: 'flutterJump',
  },
  {
    id: 'watering-can',
    slot: 'hand',
    emoji: '🚿',
    name: { es: 'Regadera del jardín', en: 'garden watering can' },
    source: 'garden',
    requiredCount: 5,
    primaryColor: '#17734b',
    accentColor: '#ffd23f',
  },
  // Dynamic World Quests
  {
    id: 'explorer-hat',
    slot: 'hat',
    emoji: '🧭',
    name: { es: 'Gorro explorador', en: 'explorer hat' },
    source: 'quests',
    requiredCount: 1,
    primaryColor: '#2f9e44',
    accentColor: '#f5a800',
  },
  {
    id: 'star-backpack',
    slot: 'back',
    emoji: '🎒',
    name: { es: 'Mochila de estrellas', en: 'star backpack' },
    source: 'quests',
    requiredCount: 3,
    primaryColor: '#ff6b6b',
    accentColor: '#ffd23f',
  },
  {
    id: 'firefly-lantern',
    slot: 'hand',
    emoji: '🏮',
    name: { es: 'Farol luciérnaga', en: 'firefly lantern' },
    source: 'quests',
    requiredCount: 6,
    primaryColor: '#ffd23f',
    accentColor: '#ff6b6b',
  },
  // Melody Reef
  {
    id: 'coral-headphones',
    slot: 'hat',
    emoji: '🎧',
    name: { es: 'Auriculares de coral', en: 'coral headphones' },
    source: 'melody',
    requiredCount: 1,
    primaryColor: '#2ec4b6',
    accentColor: '#ff7eb6',
  },
  {
    id: 'maraca-wand',
    slot: 'hand',
    emoji: '🪇',
    name: { es: 'Maraca tropical', en: 'tropical maraca' },
    source: 'melody',
    requiredCount: 3,
    primaryColor: '#ffd23f',
    accentColor: '#ff6b6b',
  },
  {
    id: 'shell-cape',
    slot: 'back',
    emoji: '🐚',
    name: { es: 'Capa de caracola', en: 'seashell cape' },
    source: 'melody',
    requiredCount: 5,
    primaryColor: '#ff7eb6',
    accentColor: '#ffd23f',
  },
  // Balance Workshop
  {
    id: 'builder-helmet',
    slot: 'hat',
    emoji: '⛑️',
    name: { es: 'Casco de ingeniero', en: 'engineer helmet' },
    source: 'balance',
    requiredCount: 1,
    primaryColor: '#ffd23f',
    accentColor: '#ff6b6b',
  },
  {
    id: 'golden-wrench',
    slot: 'hand',
    emoji: '🔧',
    name: { es: 'Llave dorada', en: 'golden wrench' },
    source: 'balance',
    requiredCount: 3,
    primaryColor: '#f5a800',
    accentColor: '#1f1b3d',
  },
  {
    id: 'gear-pack',
    slot: 'back',
    emoji: '⚙️',
    name: { es: 'Mochila de engranajes', en: 'gear pack' },
    source: 'balance',
    requiredCount: 5,
    primaryColor: '#8d5b34',
    accentColor: '#ffd23f',
  },
  // Star Observatory
  {
    id: 'astro-visor',
    slot: 'accessory',
    emoji: '🥽',
    name: { es: 'Gafas estelares', en: 'starlight goggles' },
    source: 'stars',
    requiredCount: 1,
    primaryColor: '#5b3df5',
    accentColor: '#ffd23f',
  },
  {
    id: 'star-wand',
    slot: 'hand',
    emoji: '🪄',
    name: { es: 'Varita de estrellas', en: 'starlight wand' },
    source: 'stars',
    requiredCount: 3,
    primaryColor: '#ffd23f',
    accentColor: '#7c5cff',
    flair: 'sparkleJump',
  },
  {
    id: 'cosmos-cape',
    slot: 'back',
    emoji: '🌌',
    name: { es: 'Capa cósmica', en: 'cosmic cape' },
    source: 'stars',
    requiredCount: 5,
    primaryColor: '#2c1e66',
    accentColor: '#ffd23f',
  },
  // Mosaic Patio
  {
    id: 'mosaic-visor',
    slot: 'hat',
    emoji: '🧢',
    name: { es: 'Visera de mosaico', en: 'mosaic visor' },
    source: 'mosaic',
    requiredCount: 1,
    primaryColor: '#2ec4b6',
    accentColor: '#ffd23f',
  },
  {
    id: 'tile-trowel',
    slot: 'hand',
    emoji: '🧩',
    name: { es: 'Paleta artesana', en: 'artisan trowel' },
    source: 'mosaic',
    requiredCount: 3,
    primaryColor: '#ff6b6b',
    accentColor: '#ffd23f',
  },
  {
    id: 'turtle-shell-pack',
    slot: 'back',
    emoji: '🐢',
    name: { es: 'Caparazón mosaico', en: 'mosaic turtle shell' },
    source: 'mosaic',
    requiredCount: 5,
    primaryColor: '#2f9e44',
    accentColor: '#ffd23f',
  },
];

export const GEAR_BY_ID: Record<GearId, GearItem> = Object.fromEntries(
  GEAR_CATALOG.map((item) => [item.id, item]),
) as Record<GearId, GearItem>;

export const GEAR_SLOT_LABELS: Record<GearSlot, Bi> = {
  hat: { es: 'Cabeza', en: 'Head' },
  back: { es: 'Espalda', en: 'Back' },
  hand: { es: 'Mano', en: 'Hand' },
  accessory: { es: 'Accesorio', en: 'Accessory' },
};

const SOURCE_LABELS: Record<GearUnlockSource, Bi> = {
  market: { es: 'Mercado del Sol', en: 'Market Quest' },
  compass: { es: 'Bahía de la Brújula', en: 'Compass Island' },
  colors: { es: 'Atelier Camaleón', en: 'Color Chameleon' },
  recipe: { es: 'Cocina del Bosque', en: 'Recipe Lab' },
  station: { es: 'Estación Central', en: 'Train Station' },
  detective: { es: 'Plaza de Pistas', en: 'Mystery Detective' },
  words: { es: 'Torre del Búho', en: 'Word Workshop' },
  garden: { es: 'Jardín de Maya', en: 'Bloom Garden' },
  melody: { es: 'Arrecife Musical', en: 'Melody Reef' },
  balance: { es: 'Taller de Balanzas', en: 'Balance Workshop' },
  stars: { es: 'Observatorio Estelar', en: 'Star Observatory' },
  mosaic: { es: 'Patio de Mosaicos', en: 'Mosaic Patio' },
  quests: { es: 'Misiones de la isla', en: 'Island quests' },
};

export function progressCountForSource(
  progress: Progress,
  questsCompleted: number,
  source: GearUnlockSource,
): number {
  switch (source) {
    case 'market': return Math.max(progress.market.stickers.length, progress.market.served);
    case 'compass': return Math.max(progress.compass.treasures.length, progress.compass.found);
    case 'colors': return Math.max(progress.colors.colours.length, progress.colors.painted);
    case 'recipe': return Math.max(progress.recipe.dishes.length, progress.recipe.cooked);
    case 'station': return Math.max(progress.station.stamps.length, progress.station.dispatched);
    case 'detective': return Math.max(progress.detective.badges.length, progress.detective.solved);
    case 'words': return Math.max(progress.words.badges.length, progress.words.solved);
    case 'garden': return Math.max(progress.garden.flowers.length, progress.garden.planted);
    case 'melody': return Math.max(progress.melody.badges.length, progress.melody.played);
    case 'balance': return Math.max(progress.balance.badges.length, progress.balance.weighed);
    case 'stars': return Math.max(progress.stars.badges.length, progress.stars.charted);
    case 'mosaic': return Math.max(progress.mosaic.badges.length, progress.mosaic.tiled);
    case 'quests': return questsCompleted;
  }
}

/** Returns IDs of gear items newly unlocked by current progress and completed island quests. */
export function evaluateGearUnlocks(
  progress: Progress,
  questsCompleted: number,
  alreadyUnlocked: readonly GearId[],
): GearId[] {
  const unlockedSet = new Set<GearId>(alreadyUnlocked);
  const newlyUnlocked: GearId[] = [];
  for (const item of GEAR_CATALOG) {
    if (unlockedSet.has(item.id)) continue;
    if (progressCountForSource(progress, questsCompleted, item.source) >= item.requiredCount) {
      newlyUnlocked.push(item.id);
    }
  }
  return newlyUnlocked;
}

export function gearUnlockHint(item: GearItem): Bi {
  const src = SOURCE_LABELS[item.source];
  if (item.source === 'quests') {
    const esNoun = item.requiredCount === 1 ? 'misión' : 'misiones';
    const enNoun = item.requiredCount === 1 ? 'quest' : 'quests';
    return {
      es: `Completa ${item.requiredCount} ${esNoun} en ${src.es}`,
      en: `Complete ${item.requiredCount} ${enNoun} on the island`,
    };
  }
  const esNoun = item.requiredCount === 1 ? 'estrella' : 'estrellas';
  const enNoun = item.requiredCount === 1 ? 'reward' : 'rewards';
  return {
    es: `${item.requiredCount} ${esNoun} en ${src.es}`,
    en: `${item.requiredCount} ${enNoun} in ${src.en}`,
  };
}
