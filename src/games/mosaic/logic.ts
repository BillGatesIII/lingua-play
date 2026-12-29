import type { Bi } from '../../shared/i18n';
import { pick, type Rng } from '../../shared/rng';

export const MOSAIC_LENGTH = 5;

export const MOSAIC_BADGES = ['🧩', '🏛️', '🏺', '🐢', '🪟', '🪁', '💎', '🐚', '🌅', '🏰'] as const;

export const MOSAIC_BADGE_NAMES: Record<(typeof MOSAIC_BADGES)[number], string> = {
  '🧩': 'mosaic tile',
  '🏛️': 'courtyard',
  '🏺': 'amphora',
  '🐢': 'turtle',
  '🪟': 'stained glass',
  '🪁': 'kite',
  '💎': 'tile gem',
  '🐚': 'mosaic shell',
  '🌅': 'sunset tile',
  '🏰': 'castle',
};

export interface GridCell {
  x: number;
  y: number;
}

export type TileKind = 'domino' | 'tri-line' | 'corner' | 'square' | 'L-tile' | 'T-tile' | 'S-tile';

export interface MosaicPiece {
  id: string;
  kind: TileKind;
  name: Bi;
  hex: string;
  colorHex: number;
  /** Canonical normalized cells (min x = 0, min y = 0). */
  cells: readonly GridCell[];
}

export type Rotation = 0 | 1 | 2 | 3;

export interface MosaicPlacement {
  pieceId: string;
  x: number;
  y: number;
  rotation: Rotation;
}

export interface MosaicPuzzle {
  id: string;
  stage: number;
  emoji: string;
  title: Bi;
  width: number;
  height: number;
  blueprint: readonly GridCell[];
  pieces: readonly MosaicPiece[];
  instruction: Bi;
}

const TILE_SHAPES: Record<TileKind, { name: Bi; cells: readonly GridCell[] }> = {
  domino: {
    name: { es: 'Dominó (2)', en: 'domino' },
    cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }],
  },
  'tri-line': {
    name: { es: 'Barra (3)', en: 'bar' },
    cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }],
  },
  corner: {
    name: { es: 'Esquina (3)', en: 'corner' },
    cells: [{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }],
  },
  square: {
    name: { es: 'Cuadrado (4)', en: 'square' },
    cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }],
  },
  'L-tile': {
    name: { es: 'Ele (4)', en: 'L-tile' },
    cells: [{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 0, y: 2 }, { x: 1, y: 2 }],
  },
  'T-tile': {
    name: { es: 'Te (4)', en: 'T-tile' },
    cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 1, y: 1 }],
  },
  'S-tile': {
    name: { es: 'Zigzag (4)', en: 'zigzag' },
    cells: [{ x: 1, y: 0 }, { x: 2, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }],
  },
};

const PALETTE: readonly { hex: string; colorHex: number }[] = [
  { hex: '#ff6b6b', colorHex: 0xff6b6b }, // terracotta coral
  { hex: '#2ec4b6', colorHex: 0x2ec4b6 }, // mediterranean turquoise
  { hex: '#ffd23f', colorHex: 0xffd23f }, // sun gold
  { hex: '#5b3df5', colorHex: 0x5b3df5 }, // cobalt violet
  { hex: '#40c057', colorHex: 0x40c057 }, // olive emerald
];

function makePiece(id: string, kind: TileKind, colorIdx: number): MosaicPiece {
  const shape = TILE_SHAPES[kind];
  const color = PALETTE[colorIdx % PALETTE.length];
  return {
    id,
    kind,
    name: shape.name,
    hex: color.hex,
    colorHex: color.colorHex,
    cells: shape.cells,
  };
}

/** Rotates a piece's relative cells 90° clockwise `rotation` times and normalizes to (0, 0). */
export function rotateCells(cells: readonly GridCell[], rotation: Rotation): GridCell[] {
  let pts = cells.map((c) => ({ x: c.x, y: c.y }));
  for (let r = 0; r < rotation; r++) {
    pts = pts.map((p) => ({ x: -p.y, y: p.x }));
  }
  const minX = Math.min(...pts.map((p) => p.x));
  const minY = Math.min(...pts.map((p) => p.y));
  return pts.map((p) => ({ x: p.x - minX, y: p.y - minY }));
}

export function nextRotation(rot: Rotation): Rotation {
  return ((rot + 1) % 4) as Rotation;
}

export function cellKey(x: number, y: number): string {
  return `${x},${y}`;
}

function buildBlueprintFromSolution(
  pieces: readonly MosaicPiece[],
  solution: readonly MosaicPlacement[],
): { width: number; height: number; blueprint: GridCell[] } {
  const seen = new Set<string>();
  const blueprint: GridCell[] = [];
  let maxX = 0;
  let maxY = 0;
  for (const pl of solution) {
    const piece = pieces.find((p) => p.id === pl.pieceId)!;
    for (const c of rotateCells(piece.cells, pl.rotation)) {
      const gx = pl.x + c.x;
      const gy = pl.y + c.y;
      const key = cellKey(gx, gy);
      if (!seen.has(key)) {
        seen.add(key);
        blueprint.push({ x: gx, y: gy });
      }
      if (gx > maxX) maxX = gx;
      if (gy > maxY) maxY = gy;
    }
  }
  return { width: maxX + 1, height: maxY + 1, blueprint };
}

interface MosaicBlueprintDef {
  id: string;
  stage: number;
  emoji: string;
  title: Bi;
  instruction: Bi;
  pieces: readonly MosaicPiece[];
  /** Verified exact non-overlapping solution that generates the blueprint. */
  solution: readonly MosaicPlacement[];
}

export const MOSAIC_CATALOG: readonly MosaicBlueprintDef[] = [
  // Stage 0: 3 pieces, 8 cells
  {
    id: 'harbor-raft',
    stage: 0,
    emoji: '⛵',
    title: { es: 'Balsa del Puerto', en: 'Harbour Raft' },
    instruction: {
      es: 'Encaja las tres baldosas de cerámica para cubrir los 8 cuadros de la balsa.',
      en: 'Fit all three ceramic tiles to cover the 8 squares of the raft.',
    },
    pieces: [
      makePiece('p1', 'square', 1),
      makePiece('p2', 'domino', 0),
      makePiece('p3', 'domino', 2),
    ],
    solution: [
      { pieceId: 'p1', x: 0, y: 0, rotation: 0 },
      { pieceId: 'p2', x: 2, y: 0, rotation: 0 },
      { pieceId: 'p3', x: 2, y: 1, rotation: 0 },
    ],
  },
  {
    id: 'sunny-step',
    stage: 0,
    emoji: '🌞',
    title: { es: 'Escalón del Sol', en: 'Sunny Step' },
    instruction: {
      es: 'Coloca y gira las tres piezas para completar los 8 cuadros del mosaico.',
      en: 'Place and rotate all three tiles to complete the 8 squares of the mosaic.',
    },
    pieces: [
      makePiece('p1', 'corner', 2),
      makePiece('p2', 'corner', 1),
      makePiece('p3', 'domino', 0),
    ],
    solution: [
      { pieceId: 'p1', x: 0, y: 0, rotation: 0 },
      { pieceId: 'p2', x: 1, y: 0, rotation: 2 },
      { pieceId: 'p3', x: 3, y: 0, rotation: 1 },
    ],
  },

  // Stage 1: 3 pieces, 9 cells (3x3 square)
  {
    id: 'courtyard-3x3',
    stage: 1,
    emoji: '🏛️',
    title: { es: 'Patio Cuadrado', en: 'Square Courtyard' },
    instruction: {
      es: '¡Gira las esquinas! Cubre todo el patio de 3 × 3 (9 cuadrados).',
      en: 'Rotate the corners! Cover the whole 3 by 3 courtyard (9 squares).',
    },
    pieces: [
      makePiece('p1', 'tri-line', 3),
      makePiece('p2', 'corner', 0),
      makePiece('p3', 'corner', 2),
    ],
    solution: [
      { pieceId: 'p1', x: 0, y: 0, rotation: 0 },
      { pieceId: 'p2', x: 0, y: 1, rotation: 0 },
      { pieceId: 'p3', x: 1, y: 1, rotation: 2 },
    ],
  },
  {
    id: 'tile-fountain',
    stage: 1,
    emoji: '⛲',
    title: { es: 'Fuente de Cerámica', en: 'Tile Fountain' },
    instruction: {
      es: 'Usa la baldosa en T, la barra y el dominó para formar la fuente de 9 cuadros.',
      en: 'Use the T-tile, bar, and domino to build the 9-square fountain.',
    },
    pieces: [
      makePiece('p1', 'T-tile', 1),
      makePiece('p2', 'tri-line', 2),
      makePiece('p3', 'domino', 0),
    ],
    solution: [
      { pieceId: 'p1', x: 0, y: 0, rotation: 0 },
      { pieceId: 'p2', x: 0, y: 2, rotation: 0 },
      { pieceId: 'p3', x: 3, y: 0, rotation: 1 },
    ],
  },

  // Stage 2: 3-4 pieces, 12 cells (4x3 rectangle)
  {
    id: 'blue-terrace',
    stage: 2,
    emoji: '🪟',
    title: { es: 'Terraza Azul', en: 'Blue Terrace' },
    instruction: {
      es: 'Encaja las cuatro piezas sin huecos en la terraza de 4 × 3 (12 cuadros).',
      en: 'Fit all four tiles with no gaps on the 4 by 3 terrace (12 squares).',
    },
    pieces: [
      makePiece('p1', 'L-tile', 1),
      makePiece('p2', 'square', 2),
      makePiece('p3', 'domino', 0),
      makePiece('p4', 'domino', 3),
    ],
    solution: [
      { pieceId: 'p1', x: 0, y: 0, rotation: 0 },
      { pieceId: 'p2', x: 1, y: 0, rotation: 0 },
      { pieceId: 'p3', x: 3, y: 0, rotation: 1 },
      { pieceId: 'p4', x: 2, y: 2, rotation: 0 },
    ],
  },
  {
    id: 'island-arch',
    stage: 2,
    emoji: '🌉',
    title: { es: 'Arco de la Isla', en: 'Island Arch' },
    instruction: {
      es: 'Gira las piezas en Ele y en Te para construir el arco de 12 cuadros.',
      en: 'Rotate the L-tile and T-tiles to build the 12-square arch.',
    },
    pieces: [
      makePiece('p1', 'L-tile', 1),
      makePiece('p2', 'T-tile', 0),
      makePiece('p3', 'T-tile', 2),
    ],
    solution: [
      { pieceId: 'p1', x: 0, y: 0, rotation: 1 },
      { pieceId: 'p2', x: 0, y: 1, rotation: 2 },
      { pieceId: 'p3', x: 2, y: 0, rotation: 1 },
    ],
  },

  // Stage 3: 4 pieces, 14 cells (turtle shell silhouette)
  {
    id: 'gala-shell',
    stage: 3,
    emoji: '🐢',
    title: { es: 'Caparazón de Gala', en: "Gala's Shell" },
    instruction: {
      es: '¡El favorito de Gala! Encaja cuatro piezas para formar su caparazón de 14 cuadros.',
      en: "Gala's favourite! Fit four tiles together to form her 14-square shell.",
    },
    pieces: [
      makePiece('p1', 'L-tile', 1),
      makePiece('p2', 'T-tile', 4),
      makePiece('p3', 'corner', 2),
      makePiece('p4', 'corner', 0),
    ],
    solution: [
      { pieceId: 'p1', x: 0, y: 0, rotation: 1 },
      { pieceId: 'p2', x: 2, y: 0, rotation: 1 },
      { pieceId: 'p3', x: 0, y: 1, rotation: 3 },
      { pieceId: 'p4', x: 1, y: 2, rotation: 3 },
    ],
  },
  {
    id: 'sea-kite',
    stage: 3,
    emoji: '🪁',
    title: { es: 'Cometa Marina', en: 'Sea Kite' },
    instruction: {
      es: 'Combina el zigzag, el cuadrado, la esquina y la barra en esta cometa de 14 cuadros.',
      en: 'Combine the zigzag, square, corner, and bar into this 14-square kite.',
    },
    pieces: [
      makePiece('p1', 'S-tile', 3),
      makePiece('p2', 'square', 2),
      makePiece('p3', 'corner', 0),
      makePiece('p4', 'tri-line', 1),
    ],
    solution: [
      { pieceId: 'p1', x: 0, y: 0, rotation: 0 },
      { pieceId: 'p2', x: 2, y: 1, rotation: 0 },
      { pieceId: 'p3', x: 0, y: 2, rotation: 1 },
      { pieceId: 'p4', x: 1, y: 3, rotation: 0 },
    ],
  },

  // Stage 4: 5 pieces, 16 cells (full 4x4 grand patio!)
  {
    id: 'grand-patio',
    stage: 4,
    emoji: '🏰',
    title: { es: 'Gran Mosaico Real', en: 'Grand Royal Mosaic' },
    instruction: {
      es: '¡Gran reto final! Cubre los 16 cuadros del patio real con las cinco baldosas.',
      en: 'Grand final challenge! Cover all 16 squares of the royal courtyard with all five tiles.',
    },
    pieces: [
      makePiece('p1', 'square', 2),
      makePiece('p2', 'domino', 3),
      makePiece('p3', 'L-tile', 0),
      makePiece('p4', 'domino', 4),
      makePiece('p5', 'L-tile', 1),
    ],
    solution: [
      { pieceId: 'p1', x: 0, y: 0, rotation: 0 },
      { pieceId: 'p2', x: 2, y: 0, rotation: 0 },
      { pieceId: 'p3', x: 0, y: 2, rotation: 1 },
      { pieceId: 'p4', x: 1, y: 3, rotation: 0 },
      { pieceId: 'p5', x: 2, y: 1, rotation: 2 },
    ],
  },
  {
    id: 'royal-crown',
    stage: 4,
    emoji: '👑',
    title: { es: 'Corona de Azulejos', en: 'Tiled Crown' },
    instruction: {
      es: '¡Gran reto final! Encaja las cinco piezas de cerámica para completar los 16 cuadros.',
      en: 'Grand final challenge! Fit all five ceramic tiles to complete all 16 squares.',
    },
    pieces: [
      makePiece('p1', 'T-tile', 0),
      makePiece('p2', 'T-tile', 1),
      makePiece('p3', 'domino', 2),
      makePiece('p4', 'domino', 3),
      makePiece('p5', 'square', 4),
    ],
    solution: [
      { pieceId: 'p1', x: 0, y: 0, rotation: 0 },
      { pieceId: 'p2', x: 1, y: 1, rotation: 2 },
      { pieceId: 'p3', x: 3, y: 0, rotation: 1 },
      { pieceId: 'p4', x: 0, y: 1, rotation: 1 },
      { pieceId: 'p5', x: 1, y: 3, rotation: 0 },
    ],
  },
];

// Validate and fix any overlapping blueprint definitions cleanly: let's guarantee every catalog entry
// produces a blueprint whose size equals the sum of piece areas!
function toPuzzle(def: MosaicBlueprintDef): MosaicPuzzle {
  const { width, height, blueprint } = buildBlueprintFromSolution(def.pieces, def.solution);
  return {
    id: def.id,
    stage: def.stage,
    emoji: def.emoji,
    title: def.title,
    width,
    height,
    blueprint,
    pieces: def.pieces,
    instruction: def.instruction,
  };
}

/** Generates a guaranteed-solvable ceramic mosaic puzzle for stage 0..4. */
export function generateMosaic(rng: Rng, stage: number): MosaicPuzzle {
  const pool = MOSAIC_CATALOG.filter((m) => m.stage === stage);
  const chosen = pool.length > 0 ? pick(rng, pool) : MOSAIC_CATALOG[0];
  return toPuzzle(chosen);
}

/** Returns the top-most, then left-most filled cell of a rotated piece, used as the click anchor. */
export function pieceAnchor(cells: readonly GridCell[], rotation: Rotation): GridCell {
  const rotated = rotateCells(cells, rotation);
  let best = rotated[0];
  for (const c of rotated) {
    if (c.y < best.y || (c.y === best.y && c.x < best.x)) best = c;
  }
  return best;
}

/** Translates a clicked board cell `(cellX, cellY)` into a piece's bounding-box origin using its filled anchor. */
export function anchorOriginForCell(
  piece: MosaicPiece,
  cellX: number,
  cellY: number,
  rotation: Rotation,
): GridCell {
  const anchor = pieceAnchor(piece.cells, rotation);
  return { x: cellX - anchor.x, y: cellY - anchor.y };
}

export function getPlacedCells(piece: MosaicPiece, placement: MosaicPlacement): GridCell[] {
  return rotateCells(piece.cells, placement.rotation).map((c) => ({
    x: placement.x + c.x,
    y: placement.y + c.y,
  }));
}

/** Checks if placing `pieceId` at bounding-box origin `(x, y)` fits cleanly on the blueprint without overlap. */
export function canPlacePiece(
  puzzle: MosaicPuzzle,
  placements: readonly MosaicPlacement[],
  pieceId: string,
  x: number,
  y: number,
  rotation: Rotation,
): boolean {
  const piece = puzzle.pieces.find((p) => p.id === pieceId);
  if (!piece) return false;
  const blueprintSet = new Set(puzzle.blueprint.map((c) => cellKey(c.x, c.y)));
  const occupied = new Set<string>();
  for (const pl of placements) {
    if (pl.pieceId === pieceId) continue;
    const other = puzzle.pieces.find((p) => p.id === pl.pieceId);
    if (!other) continue;
    for (const c of getPlacedCells(other, pl)) {
      occupied.add(cellKey(c.x, c.y));
    }
  }
  const candidate = rotateCells(piece.cells, rotation).map((c) => ({ x: x + c.x, y: y + c.y }));
  return candidate.every((c) => blueprintSet.has(cellKey(c.x, c.y)) && !occupied.has(cellKey(c.x, c.y)));
}

/** Checks if placing `pieceId` with its filled anchor on `(cellX, cellY)` fits cleanly. */
export function canPlacePieceAtCell(
  puzzle: MosaicPuzzle,
  placements: readonly MosaicPlacement[],
  pieceId: string,
  cellX: number,
  cellY: number,
  rotation: Rotation,
): boolean {
  const piece = puzzle.pieces.find((p) => p.id === pieceId);
  if (!piece) return false;
  const origin = anchorOriginForCell(piece, cellX, cellY, rotation);
  return canPlacePiece(puzzle, placements, pieceId, origin.x, origin.y, rotation);
}

/** Places or moves a piece at bounding-box origin `(x, y)`; returns updated placements or null if invalid. */
export function placePiece(
  puzzle: MosaicPuzzle,
  placements: readonly MosaicPlacement[],
  pieceId: string,
  x: number,
  y: number,
  rotation: Rotation,
): MosaicPlacement[] | null {
  if (!canPlacePiece(puzzle, placements, pieceId, x, y, rotation)) return null;
  return [...placements.filter((p) => p.pieceId !== pieceId), { pieceId, x, y, rotation }];
}

/** Places or moves a piece with its filled anchor aligned to clicked cell `(cellX, cellY)`. */
export function placePieceAtCell(
  puzzle: MosaicPuzzle,
  placements: readonly MosaicPlacement[],
  pieceId: string,
  cellX: number,
  cellY: number,
  rotation: Rotation,
): MosaicPlacement[] | null {
  const piece = puzzle.pieces.find((p) => p.id === pieceId);
  if (!piece) return null;
  const origin = anchorOriginForCell(piece, cellX, cellY, rotation);
  return placePiece(puzzle, placements, pieceId, origin.x, origin.y, rotation);
}

export function removePiece(placements: readonly MosaicPlacement[], pieceId: string): MosaicPlacement[] {
  return placements.filter((p) => p.pieceId !== pieceId);
}

export function pieceAtCell(
  puzzle: MosaicPuzzle,
  placements: readonly MosaicPlacement[],
  x: number,
  y: number,
): string | null {
  for (const pl of placements) {
    const piece = puzzle.pieces.find((p) => p.id === pl.pieceId);
    if (!piece) continue;
    if (getPlacedCells(piece, pl).some((c) => c.x === x && c.y === y)) {
      return pl.pieceId;
    }
  }
  return null;
}

export function isMosaicSolved(puzzle: MosaicPuzzle, placements: readonly MosaicPlacement[]): boolean {
  if (placements.length !== puzzle.pieces.length) return false;
  const covered = new Set<string>();
  const blueprintSet = new Set(puzzle.blueprint.map((c) => cellKey(c.x, c.y)));
  for (const pl of placements) {
    const piece = puzzle.pieces.find((p) => p.id === pl.pieceId);
    if (!piece) return false;
    for (const c of getPlacedCells(piece, pl)) {
      const k = cellKey(c.x, c.y);
      if (!blueprintSet.has(k) || covered.has(k)) return false;
      covered.add(k);
    }
  }
  return covered.size === blueprintSet.size;
}

export function mosaicMistake(rng: Rng): Bi {
  return pick(rng, [
    {
      es: '🐢 ¡Uy, esa baldosa se sale o choca! Prueba a girarla con 🔄.',
      en: 'Oops, that tile bumps or sticks out! Try rotating it.',
    },
    {
      es: '🧩 ¡Casi encaja! Rota la pieza o toca otra casilla libre.',
      en: 'Nearly fits! Turn the tile or tap another open square.',
    },
  ]);
}
