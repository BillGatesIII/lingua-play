import { COLORS, POTS, recipePots, type ColorId } from '../../games/colors/logic';
import { TREASURES } from '../../games/compass/logic';
import { generatePattern } from '../../games/garden/logic';
import { PRODUCTS } from '../../games/market/logic';
import { WORDS } from '../../games/words/logic';
import { numberWord } from '../../shared/i18n';
import { pick, randInt, shuffle, type Rng } from '../../shared/rng';
import type { DynamicQuest, QuestKind, QuestSpawnPoint } from './questTypes';

export interface VillagerSummary {
  id: string;
  name: string;
  emoji: string;
  hat: 'cap' | 'crown' | 'none';
  glasses: boolean;
  badge: number;
}

const OPEN_MEADOW_SPOTS: readonly QuestSpawnPoint[] = [
  { x: -22, z: 16 },
  { x: 12, z: 6 },
  { x: -16, z: -2 },
  { x: 6, z: 13 },
  { x: 6, z: -14 },
  { x: 10, z: -22 },
];

const TREASURE_SPOTS: readonly { spot: QuestSpawnPoint; landmark: { es: string; en: string }; dir: { es: string; en: string } }[] = [
  { spot: { x: 12, z: 16 }, landmark: { es: 'la plaza', en: 'the plaza' }, dir: { es: 'al sureste', en: 'south-east' } },
  { spot: { x: -15, z: 9 }, landmark: { es: 'el mercado', en: 'the market' }, dir: { es: 'al sureste', en: 'south-east' } },
  { spot: { x: 12, z: -13 }, landmark: { es: 'el refugio', en: 'the treehouse' }, dir: { es: 'al este', en: 'east' } },
  { spot: { x: -16, z: -5 }, landmark: { es: 'la cocina', en: 'the kitchen' }, dir: { es: 'al sur', en: 'south' } },
];

const WILD_COLORS: readonly ColorId[] = ['orange', 'green', 'purple', 'pink', 'lightblue'];

const ALL_QUEST_KINDS: readonly QuestKind[] = [
  'delivery',
  'treasure-hunt',
  'wild-chameleon',
  'village-mystery',
  'stepping-stones',
  'runaway-sign',
];

export function generateDynamicQuest(
  rng: Rng,
  seqIndex: number,
  villagers: readonly VillagerSummary[],
  preferredKind?: QuestKind,
): DynamicQuest {
  const kind = preferredKind ?? ALL_QUEST_KINDS[seqIndex % ALL_QUEST_KINDS.length];
  const id = `q-${seqIndex}-${kind}`;

  if (kind === 'delivery' && villagers.length > 0) {
    const recipient = pick(rng, villagers);
    const product = pick(rng, PRODUCTS.slice(0, 6));
    const qty = randInt(rng, 2, 3);
    return {
      kind: 'delivery',
      id,
      title: { es: `Entrega para ${recipient.name}`, en: `Delivery for ${recipient.name}` },
      prompt: {
        es: `${recipient.emoji} ${recipient.name} pide ${numberWord(qty, 'es', product.gender)} ${product.es.many} ${product.emoji}. ¡Recógelo en el camino del mercado!`,
        en: `${recipient.name} asks for ${numberWord(qty, 'en')} ${product.en.many}. Pick up the basket near the market!`,
      },
      productEmoji: product.emoji,
      productName: { es: product.es.many, en: product.en.many },
      qty,
      pickupSpot: { x: -14, z: 6.5 },
      recipientVillagerId: recipient.id,
      recipientName: recipient.name,
    };
  }

  if (kind === 'treasure-hunt') {
    const pickSpot = pick(rng, TREASURE_SPOTS);
    const rewardEmoji = pick(rng, TREASURES);
    return {
      kind: 'treasure-hunt',
      id,
      title: { es: 'Tesoro escondido', en: 'Hidden treasure' },
      prompt: {
        es: `🧭 ¡Botella pirata! Hay un tesoro brillante ${pickSpot.dir.es} de ${pickSpot.landmark.es}. ¡Busca la X dorada!`,
        en: `Message in a bottle! A shiny treasure is hidden ${pickSpot.dir.en} of ${pickSpot.landmark.en}. Find the golden X!`,
      },
      landmarkName: pickSpot.landmark,
      targetSpot: pickSpot.spot,
      rewardEmoji,
    };
  }

  if (kind === 'wild-chameleon') {
    const targetColor = pick(rng, WILD_COLORS);
    const spot = pick(rng, OPEN_MEADOW_SPOTS);
    const needed = recipePots(targetColor);
    const extra = POTS.filter((p) => !needed.includes(p)).slice(0, 1);
    const availablePots = shuffle(rng, [...needed, ...extra]);
    const cInfo = COLORS[targetColor];
    return {
      kind: 'wild-chameleon',
      id,
      title: { es: 'Camaleón travieso', en: 'Wild chameleon' },
      prompt: {
        es: `🦎 ¡Un camaleón se esconde en el prado! Quiere ser ${cInfo.name.es}. Toca las flores de color cerca de él.`,
        en: `A chameleon is hiding in the meadow! It wants to be ${cInfo.name.en}. Tap the colour flowers beside it!`,
      },
      spot,
      targetColor,
      availablePots,
    };
  }

  if (kind === 'village-mystery' && villagers.length > 0) {
    const target = pick(rng, villagers);
    const hatEs = target.hat === 'cap' ? 'lleva gorra' : target.hat === 'crown' ? 'lleva corona' : 'no lleva gorro';
    const hatEn = target.hat === 'cap' ? 'wears a cap' : target.hat === 'crown' ? 'wears a crown' : 'wears no hat';
    const glassEs = target.glasses ? 'lleva gafas' : 'no lleva gafas';
    const glassEn = target.glasses ? 'wears glasses' : 'does not wear glasses';
    const parityEs = target.badge % 2 === 0 ? 'número par' : 'número impar';
    const parityEn = target.badge % 2 === 0 ? 'an even badge' : 'an odd badge';
    return {
      kind: 'village-mystery',
      id,
      title: { es: 'Misterio en la plaza', en: 'Plaza mystery' },
      prompt: {
        es: `🔎 Busca al vecino que ${hatEs}, ${glassEs} y tiene ${parityEs}. ¡Haz clic en él!`,
        en: `Find the villager who ${hatEn}, ${glassEn}, and has ${parityEn}. Click them!`,
      },
      targetVillagerId: target.id,
      targetName: target.name,
    };
  }

  if (kind === 'stepping-stones') {
    const spot = pick(rng, OPEN_MEADOW_SPOTS);
    const pattern = generatePattern(rng, randInt(rng, 0, 2));
    return {
      kind: 'stepping-stones',
      id,
      title: { es: 'Piedras mágicas', en: 'Magic stepping stones' },
      prompt: {
        es: `🪨 ${pattern.instruction.es} Toca la piedra con el número correcto.`,
        en: `${pattern.instruction.en} Tap the stone with the right number.`,
      },
      spot,
      sequence: pattern.slots,
      answer: pattern.answer,
      choices: pattern.choices,
    };
  }

  // Fallback & 'runaway-sign'
  const shortWords = WORDS.filter((w) => w.answer.es.length <= 5 && !w.answer.es.includes(' '));
  const word = pick(rng, shortWords.length ? shortWords : WORDS);
  const answer = word.answer.es.toUpperCase();
  const spot = pick(rng, OPEN_MEADOW_SPOTS);
  return {
    kind: 'runaway-sign',
    id,
    title: { es: 'Cartel volador', en: 'Runaway sign' },
    prompt: {
      es: `🔤 El viento revolvió las letras de ${word.emoji}: ordena las letras para formar «${word.clue.es}».`,
      en: `The wind scrambled the letters for ${word.answer.en}. Tap them in order!`,
    },
    spot,
    wordEmoji: word.emoji,
    wordAnswer: answer,
    wordEnglish: word.answer.en,
    scrambledLetters: shuffle(rng, [...answer]),
  };
}
