import type { Bi } from '../../shared/i18n';
import { pick, randInt, type Rng } from '../../shared/rng';

export const STAR_GRID_SIZE = 5;
export const STARS_LENGTH = 5;

export const STAR_BADGES = ['⭐', '🌙', '☄️', '🪐', '🌌', '🔭', '🛸', '🚀', '🌠', '☀️'] as const;

export const STAR_BADGE_NAMES: Record<(typeof STAR_BADGES)[number], string> = {
  '⭐': 'star',
  '🌙': 'crescent moon',
  '☄️': 'comet',
  '🪐': 'ringed planet',
  '🌌': 'galaxy',
  '🔭': 'telescope',
  '🛸': 'flying saucer',
  '🚀': 'rocket',
  '🌠': 'shooting star',
  '☀️': 'sun',
};

export interface StarPoint {
  x: number;
  y: number;
}

export type StarEdge = readonly [StarPoint, StarPoint];

export interface SymmetryAxis {
  kind: 'vertical' | 'horizontal';
  index: number;
}

export type StarPuzzleKind = 'shape' | 'mirror-v' | 'diamond' | 'mirror-h' | 'mirror-master';

export interface StarPuzzle {
  stage: number;
  kind: StarPuzzleKind;
  name: Bi;
  fixedStars: StarPoint[];
  targetStars: StarPoint[];
  edges: StarEdge[];
  axis?: SymmetryAxis;
  instruction: Bi;
}

export const COL_LETTERS = ['A', 'B', 'C', 'D', 'E'] as const;

export function pointKey(p: StarPoint): string {
  return `${p.x},${p.y}`;
}

export function samePoint(a: StarPoint, b: StarPoint): boolean {
  return a.x === b.x && a.y === b.y;
}

export function coordLabel(p: StarPoint): string {
  return `${COL_LETTERS[p.x] ?? '?'}${p.y + 1}`;
}

function mirrorV(p: StarPoint): StarPoint {
  return { x: STAR_GRID_SIZE - 1 - p.x, y: p.y };
}

function mirrorH(p: StarPoint): StarPoint {
  return { x: p.x, y: STAR_GRID_SIZE - 1 - p.y };
}

/** Generates a 5-stage geometry & mirror-symmetry constellation puzzle for ages 7-14. */
export function generateStarPuzzle(rng: Rng, stage: number): StarPuzzle {
  if (stage === 0) {
    // Stage 0: Complete a square or rectangle by finding the missing 4th corner!
    const w = randInt(rng, 2, 3);
    const h = randInt(rng, 2, 3);
    const x0 = randInt(rng, 0, STAR_GRID_SIZE - 1 - w);
    const y0 = randInt(rng, 0, STAR_GRID_SIZE - 1 - h);
    const corners: StarPoint[] = [
      { x: x0, y: y0 },
      { x: x0 + w, y: y0 },
      { x: x0 + w, y: y0 + h },
      { x: x0, y: y0 + h },
    ];
    const missingIdx = randInt(rng, 0, 3);
    const target = corners[missingIdx];
    const fixed = corners.filter((_, idx) => idx !== missingIdx);
    const isSquare = w === h;
    return {
      stage,
      kind: 'shape',
      name: isSquare ? { es: 'Cuadrado Estelar', en: 'Star Square' } : { es: 'Rectángulo Estelar', en: 'Star Rectangle' },
      fixedStars: fixed,
      targetStars: [target],
      edges: [
        [corners[0], corners[1]],
        [corners[1], corners[2]],
        [corners[2], corners[3]],
        [corners[3], corners[0]],
      ],
      instruction: {
        es: isSquare
          ? 'Falta una esquina para cerrar el cuadrado perfecto. ¡Enciende la estrella que falta!'
          : 'Falta una esquina para cerrar el rectángulo estelar. ¡Enciende la estrella que falta!',
        en: isSquare
          ? 'One corner is missing to finish the perfect square. Light up the missing star!'
          : 'One corner is missing to finish the star rectangle. Light up the missing star!',
      },
    };
  }

  if (stage === 1) {
    // Stage 1: Vertical mirror symmetry across column C (x = 2) with 2 stars
    const variants: [StarPoint, StarPoint][] = [
      [{ x: 0, y: 1 }, { x: 1, y: 3 }],
      [{ x: 1, y: 0 }, { x: 0, y: 2 }],
      [{ x: 0, y: 3 }, { x: 1, y: 1 }],
      [{ x: 1, y: 4 }, { x: 0, y: 1 }],
    ];
    const left = pick(rng, variants);
    const right = left.map(mirrorV);
    return {
      stage,
      kind: 'mirror-v',
      name: { es: 'Alas de Mariposa', en: 'Butterfly Wings' },
      fixedStars: [...left],
      targetStars: right,
      edges: [
        [left[0], left[1]],
        [right[0], right[1]],
        [left[0], right[0]],
        [left[1], right[1]],
      ],
      axis: { kind: 'vertical', index: 2 },
      instruction: {
        es: '🪞 Espejo vertical: refleja las dos estrellas al otro lado de la línea central.',
        en: 'Vertical mirror: reflect both stars across the centre line.',
      },
    };
  }

  if (stage === 2) {
    // Stage 2: Symmetric diamond / star compass (center axis + 2 missing points)
    const variants: { fixed: StarPoint[]; targets: StarPoint[]; edges: StarEdge[]; name: Bi }[] = [
      {
        name: { es: 'Rombo Brillante', en: 'Shining Diamond' },
        fixed: [{ x: 2, y: 0 }, { x: 0, y: 2 }, { x: 2, y: 2 }],
        targets: [{ x: 4, y: 2 }, { x: 2, y: 4 }],
        edges: [
          [{ x: 2, y: 0 }, { x: 4, y: 2 }],
          [{ x: 4, y: 2 }, { x: 2, y: 4 }],
          [{ x: 2, y: 4 }, { x: 0, y: 2 }],
          [{ x: 0, y: 2 }, { x: 2, y: 0 }],
          [{ x: 2, y: 0 }, { x: 2, y: 2 }],
          [{ x: 2, y: 2 }, { x: 2, y: 4 }],
          [{ x: 0, y: 2 }, { x: 2, y: 2 }],
          [{ x: 2, y: 2 }, { x: 4, y: 2 }],
        ],
      },
      {
        name: { es: 'Cometa Gemelo', en: 'Twin Kite' },
        fixed: [{ x: 2, y: 2 }, { x: 1, y: 2 }, { x: 2, y: 4 }],
        targets: [{ x: 3, y: 2 }, { x: 2, y: 0 }],
        edges: [
          [{ x: 2, y: 0 }, { x: 3, y: 2 }],
          [{ x: 3, y: 2 }, { x: 2, y: 4 }],
          [{ x: 2, y: 4 }, { x: 1, y: 2 }],
          [{ x: 1, y: 2 }, { x: 2, y: 0 }],
          [{ x: 1, y: 2 }, { x: 2, y: 2 }],
          [{ x: 2, y: 2 }, { x: 3, y: 2 }],
          [{ x: 2, y: 0 }, { x: 2, y: 2 }],
          [{ x: 2, y: 2 }, { x: 2, y: 4 }],
        ],
      },
      {
        name: { es: 'Cruz del Sur', en: 'Southern Cross' },
        fixed: [{ x: 2, y: 2 }, { x: 2, y: 0 }, { x: 1, y: 2 }],
        targets: [{ x: 3, y: 2 }, { x: 2, y: 4 }],
        edges: [
          [{ x: 2, y: 0 }, { x: 2, y: 2 }],
          [{ x: 2, y: 2 }, { x: 2, y: 4 }],
          [{ x: 1, y: 2 }, { x: 2, y: 2 }],
          [{ x: 2, y: 2 }, { x: 3, y: 2 }],
          [{ x: 2, y: 0 }, { x: 3, y: 2 }],
          [{ x: 2, y: 0 }, { x: 1, y: 2 }],
        ],
      },
    ];
    const chosen = pick(rng, variants);
    return {
      stage,
      kind: 'diamond',
      name: chosen.name,
      fixedStars: chosen.fixed,
      targetStars: chosen.targets,
      edges: chosen.edges,
      axis: { kind: 'vertical', index: 2 },
      instruction: {
        es: '✨ Completa la figura simétrica encendiendo las dos estrellas que faltan.',
        en: 'Complete the symmetrical star shape by lighting the two missing stars.',
      },
    };
  }

  if (stage === 3) {
    // Stage 3: Horizontal mirror symmetry across row 3 (y = 2) with 3 stars
    const variants: [StarPoint, StarPoint, StarPoint][] = [
      [{ x: 0, y: 1 }, { x: 2, y: 0 }, { x: 4, y: 1 }],
      [{ x: 1, y: 0 }, { x: 2, y: 1 }, { x: 3, y: 0 }],
      [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 3, y: 1 }],
    ];
    const top = pick(rng, variants);
    const bottom = top.map(mirrorH);
    return {
      stage,
      kind: 'mirror-h',
      name: { es: 'Reflejo en el Lago', en: 'Lake Reflection' },
      fixedStars: [...top],
      targetStars: bottom,
      edges: [
        [top[0], top[1]],
        [top[1], top[2]],
        [bottom[0], bottom[1]],
        [bottom[1], bottom[2]],
        [top[0], bottom[0]],
        [top[2], bottom[2]],
      ],
      axis: { kind: 'horizontal', index: 2 },
      instruction: {
        es: '🌊 Espejo horizontal: refleja las tres estrellas de arriba debajo de la línea brillante.',
        en: 'Horizontal mirror: reflect all three top stars below the glowing horizon line.',
      },
    };
  }

  // Stage 4: Master 3-star vertical mirror constellation
  const masterVariants: [StarPoint, StarPoint, StarPoint][] = [
    [{ x: 0, y: 0 }, { x: 1, y: 2 }, { x: 0, y: 4 }],
    [{ x: 1, y: 0 }, { x: 0, y: 2 }, { x: 1, y: 4 }],
    [{ x: 0, y: 1 }, { x: 1, y: 1 }, { x: 0, y: 3 }],
    [{ x: 1, y: 0 }, { x: 1, y: 2 }, { x: 0, y: 3 }],
  ];
  const left = pick(rng, masterVariants);
  const right = left.map(mirrorV);
  const apex: StarPoint = { x: 2, y: 2 };
  return {
    stage,
    kind: 'mirror-master',
    name: { es: 'Corona de la Galaxia', en: 'Galaxy Crown' },
    fixedStars: [...left, apex],
    targetStars: right,
    edges: [
      [left[0], left[1]],
      [left[1], left[2]],
      [right[0], right[1]],
      [right[1], right[2]],
      [left[1], apex],
      [apex, right[1]],
    ],
    axis: { kind: 'vertical', index: 2 },
    instruction: {
      es: '🌌 ¡Constelación maestra! Refleja las tres estrellas de la izquierda al lado derecho.',
      en: 'Master constellation! Mirror all three left stars onto the right side.',
    },
  };
}

export function isFixedStar(puzzle: StarPuzzle, pt: StarPoint): boolean {
  return puzzle.fixedStars.some((s) => samePoint(s, pt));
}

export function toggleStarSelection(
  puzzle: StarPuzzle,
  selected: readonly StarPoint[],
  pt: StarPoint,
): StarPoint[] {
  if (isFixedStar(puzzle, pt)) return [...selected];
  const idx = selected.findIndex((s) => samePoint(s, pt));
  if (idx >= 0) return selected.filter((_, i) => i !== idx);
  if (selected.length >= puzzle.targetStars.length) {
    // Replace oldest selection so kids never feel stuck having to deselect first
    return [...selected.slice(1), pt];
  }
  return [...selected, pt];
}

export interface StarEvaluation {
  solved: boolean;
  matched: StarPoint[];
  extra: StarPoint[];
  missing: StarPoint[];
}

export function evaluateStars(puzzle: StarPuzzle, selected: readonly StarPoint[]): StarEvaluation {
  const uniqueSelected: StarPoint[] = [];
  const selectedKeys = new Set<string>();
  for (const s of selected) {
    const k = pointKey(s);
    if (!selectedKeys.has(k)) {
      selectedKeys.add(k);
      uniqueSelected.push(s);
    }
  }
  const targetKeys = new Set(puzzle.targetStars.map(pointKey));
  const matched = uniqueSelected.filter((s) => targetKeys.has(pointKey(s)));
  const extra = uniqueSelected.filter((s) => !targetKeys.has(pointKey(s)));
  const missing = puzzle.targetStars.filter((t) => !selectedKeys.has(pointKey(t)));
  return {
    solved: extra.length === 0 && missing.length === 0,
    matched,
    extra,
    missing,
  };
}

export function starsMistake(rng: Rng, hasAxis = true): Bi {
  if (!hasAxis) {
    return pick(rng, [
      {
        es: '☄️ ¡Casi cierras la figura! Alinea la esquina con la misma fila y columna que las otras estrellas.',
        en: 'Almost closed the shape! Line up the corner with the same row and column as the other stars.',
      },
      {
        es: '🔭 Luna revisa las esquinas: «¡Mira qué columna y qué fila cierran el rectángulo!»',
        en: 'Luna checks the corners: "See which column and row complete the rectangle!"',
      },
    ]);
  }
  return pick(rng, [
    {
      es: '☄️ ¡Un cometa cruzó por ahí! Cuenta los pasos desde la línea brillante.',
      en: 'A comet zoomed past there! Count the squares from the glowing line.',
    },
    {
      es: '🔭 ¡Casi alineada! Comprueba la fila y la columna de cada estrella espejo.',
      en: 'Nearly aligned! Check the row and column of each mirror star.',
    },
    {
      es: '🦊 Luna gira el telescopio: «¡Falta ajustar una estrella para que brille simétrica!»',
      en: 'Luna turns the telescope: "Adjust a star so the constellation shines symmetrically!"',
    },
  ]);
}
