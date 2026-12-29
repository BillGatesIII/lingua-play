import type { Bi } from '../../shared/i18n';
import { numberWord } from '../../shared/i18n';
import { pick, randInt, type Rng } from '../../shared/rng';

export const BALANCE_LENGTH = 5;
export const WEIGHT_DENOMS = [1, 2, 5, 10] as const;
export type WeightDenom = (typeof WEIGHT_DENOMS)[number];

export const BALANCE_BADGES = ['⚖️', '⚙️', '🔧', '🧲', '🔨', '🧰', '🪵', '🪨', '⛓️', '🏗️'] as const;

export const BALANCE_BADGE_NAMES: Record<(typeof BALANCE_BADGES)[number], string> = {
  '⚖️': 'balance scale',
  '⚙️': 'gear',
  '🔧': 'wrench',
  '🧲': 'magnet',
  '🔨': 'hammer',
  '🧰': 'toolbox',
  '🪵': 'wood log',
  '🪨': 'stone',
  '⛓️': 'chain',
  '🏗️': 'crane',
};

export interface CargoItem {
  emoji: string;
  name: Bi;
  count: number;
  /** Known weight per item, or `null` when deduced from `clue`. */
  unitWeight: number | null;
}

export type BalanceKind = 'sum' | 'counterweight' | 'multiply' | 'mystery' | 'double-mystery';

export interface BalancePuzzle {
  stage: number;
  kind: BalanceKind;
  leftItems: CargoItem[];
  rightFixed: CargoItem[];
  leftTotal: number;
  rightFixedTotal: number;
  /** Exact sum of brass weights the player must stack on the right pan. */
  targetAdded: number;
  /** Optional algebraic hint badge displayed above the scale. */
  clue?: Bi;
  instruction: Bi;
}

interface CargoTemplate {
  emoji: string;
  name: Bi;
}

const CARGO_POOL: readonly CargoTemplate[] = [
  { emoji: '🎃', name: { es: 'calabaza', en: 'pumpkin' } },
  { emoji: '🍉', name: { es: 'sandía', en: 'watermelon' } },
  { emoji: '🥥', name: { es: 'coco', en: 'coconut' } },
  { emoji: '🍍', name: { es: 'piña', en: 'pineapple' } },
  { emoji: '📦', name: { es: 'caja', en: 'crate' } },
  { emoji: '🧀', name: { es: 'queso', en: 'cheese wheel' } },
];

const GEMS: readonly CargoTemplate[] = [
  { emoji: '💎', name: { es: 'gema azul', en: 'blue gem' } },
  { emoji: '🔮', name: { es: 'orbe morado', en: 'purple orb' } },
  { emoji: '⭐', name: { es: 'estrella dorada', en: 'gold star' } },
  { emoji: '🌙', name: { es: 'piedra lunar', en: 'moonstone' } },
];

/** Generates a 5-stage visual algebra and balance scale puzzle for ages 7-14. */
export function generateBalance(rng: Rng, stage: number): BalancePuzzle {
  if (stage === 0) {
    const a = pick(rng, CARGO_POOL);
    const b = pick(rng, CARGO_POOL.filter((c) => c.emoji !== a.emoji));
    const wa = randInt(rng, 2, 7);
    const wb = randInt(rng, 2, 6);
    const leftTotal = wa + wb;
    return {
      stage,
      kind: 'sum',
      leftItems: [
        { emoji: a.emoji, name: a.name, count: 1, unitWeight: wa },
        { emoji: b.emoji, name: b.name, count: 1, unitWeight: wb },
      ],
      rightFixed: [],
      leftTotal,
      rightFixedTotal: 0,
      targetAdded: leftTotal,
      instruction: {
        es: `Equilibra la balanza: pon pesas en el platillo derecho hasta igualar ${a.emoji} y ${b.emoji}.`,
        en: `Balance the scale: stack weights on the right pan to match the ${a.name.en} and the ${b.name.en}.`,
      },
    };
  }

  if (stage === 1) {
    const cargo = pick(rng, CARGO_POOL);
    const fixed = randInt(rng, 3, 6);
    const needed = randInt(rng, 4, 12);
    const leftTotal = fixed + needed;
    return {
      stage,
      kind: 'counterweight',
      leftItems: [{ emoji: cargo.emoji, name: cargo.name, count: 1, unitWeight: leftTotal }],
      rightFixed: [{ emoji: '🪨', name: { es: 'piedra fija', en: 'fixed stone' }, count: 1, unitWeight: fixed }],
      leftTotal,
      rightFixedTotal: fixed,
      targetAdded: needed,
      instruction: {
        es: `Ya hay una piedra de ${fixed} kg a la derecha. ¿Cuánto falta para equilibrar los ${leftTotal} kg?`,
        en: `There is already a ${fixed}-kilogram stone on the right. How much more balances ${leftTotal} kilograms?`,
      },
    };
  }

  if (stage === 2) {
    const cargo = pick(rng, CARGO_POOL);
    const extra = pick(rng, CARGO_POOL.filter((c) => c.emoji !== cargo.emoji));
    const count = randInt(rng, 2, 3);
    const unit = randInt(rng, 3, 5);
    const extraW = randInt(rng, 1, 4);
    const leftTotal = count * unit + extraW;
    return {
      stage,
      kind: 'multiply',
      leftItems: [
        { emoji: cargo.emoji, name: cargo.name, count, unitWeight: unit },
        { emoji: extra.emoji, name: extra.name, count: 1, unitWeight: extraW },
      ],
      rightFixed: [],
      leftTotal,
      rightFixedTotal: 0,
      targetAdded: leftTotal,
      instruction: {
        es: `Hay ${numberWord(count, 'es')} cargas de ${unit} kg y una extra de ${extraW} kg. ¡Equilibra la balanza!`,
        en: `There are ${numberWord(count, 'en')} loads of ${unit} kilograms plus an extra ${extraW} kilograms. Balance the scale!`,
      },
    };
  }

  if (stage === 3) {
    const gem = pick(rng, GEMS);
    const gemW = randInt(rng, 3, 6);
    const pairWeight = gemW * 2;
    const countOnPan = 3;
    const bonus = randInt(rng, 1, 3);
    const leftTotal = countOnPan * gemW + bonus;
    return {
      stage,
      kind: 'mystery',
      leftItems: [
        { emoji: gem.emoji, name: gem.name, count: countOnPan, unitWeight: null },
        { emoji: '🪵', name: { es: 'tronco', en: 'wood log' }, count: 1, unitWeight: bonus },
      ],
      rightFixed: [],
      leftTotal,
      rightFixedTotal: 0,
      targetAdded: leftTotal,
      clue: {
        es: `Pista: ${gem.emoji} + ${gem.emoji} = ${pairWeight} kg`,
        en: `Clue: two ${gem.name.en}s weigh ${pairWeight} kilograms.`,
      },
      instruction: {
        es: `¡Álgebra de taller! Si dos ${gem.emoji} pesan ${pairWeight} kg, ¿cuánto pesa el platillo izquierdo?`,
        en: `Workshop puzzle! If two ${gem.name.en}s weigh ${pairWeight} kilograms, how heavy is the left pan?`,
      },
    };
  }

  // Stage 4: Two-symbol master balance puzzle!
  const starW = randInt(rng, 3, 5);
  const delta = randInt(rng, 2, 4);
  const moonW = starW + delta;
  const fixedRight = randInt(rng, 2, 4);
  const leftTotal = moonW + starW * 2;
  const targetAdded = leftTotal - fixedRight;
  return {
    stage,
    kind: 'double-mystery',
    leftItems: [
      { emoji: '🌙', name: { es: 'piedra lunar', en: 'moonstone' }, count: 1, unitWeight: null },
      { emoji: '⭐', name: { es: 'estrella dorada', en: 'gold star' }, count: 2, unitWeight: null },
    ],
    rightFixed: [
      { emoji: '🪨', name: { es: 'piedra fija', en: 'fixed stone' }, count: 1, unitWeight: fixedRight },
    ],
    leftTotal,
    rightFixedTotal: fixedRight,
    targetAdded,
    clue: {
      es: `⭐ = ${starW} kg · 🌙 = ⭐ + ${delta} kg`,
      en: `A star weighs ${starW} kilograms, and a moonstone weighs ${delta} more than a star.`,
    },
    instruction: {
      es: `¡Reto maestro! Descubre el peso de 🌙 y ⭐ y compensa la piedra de ${fixedRight} kg.`,
      en: `Master challenge! Find the weight of the moonstone and stars, then balance against the ${fixedRight}-kilogram stone.`,
    },
  };
}

export function sumWeights(weights: readonly number[]): number {
  return weights.reduce((acc, w) => acc + w, 0);
}

/** Positive means right pan is heavier; negative means right pan is lighter; 0 means level! */
export function balanceDiff(puzzle: BalancePuzzle, addedWeights: readonly number[]): number {
  return puzzle.rightFixedTotal + sumWeights(addedWeights) - puzzle.leftTotal;
}

export function isBalanced(puzzle: BalancePuzzle, addedWeights: readonly number[]): boolean {
  return balanceDiff(puzzle, addedWeights) === 0;
}

/** Smooth normalized tilt angle in [-1, 1] for visual beams (positive tilts right side down). */
export function beamTiltNormalized(puzzle: BalancePuzzle, addedWeights: readonly number[]): number {
  const diff = balanceDiff(puzzle, addedWeights);
  return Math.max(-1, Math.min(1, diff / 8));
}

export function balanceMistake(diff: number, rng: Rng): Bi {
  if (diff < 0) {
    return pick(rng, [
      {
        es: '⬆️ El platillo derecho sigue muy ligero. ¡Añade un poco más de peso!',
        en: 'The right pan is still too light! Add a bit more weight.',
      },
      {
        es: '🦫 ¡Tito dice que falta peso a la derecha! Mira hacia dónde se inclina la barra.',
        en: 'Tito says you need more weight on the right! Watch which way the beam tilts.',
      },
    ]);
  }
  return pick(rng, [
    {
      es: '⬇️ ¡Uy, demasiado peso a la derecha! Quita una pesa para nivelar la balanza.',
      en: 'Oops, too heavy on the right! Take off a weight to level the scale.',
    },
    {
      es: '🦫 ¡Casi se vuelca! Quita alguna pesa de latón del platillo derecho.',
      en: 'Nearly tipped over! Remove a brass weight from the right pan.',
    },
  ]);
}
