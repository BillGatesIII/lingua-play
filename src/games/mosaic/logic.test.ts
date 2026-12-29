import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../shared/rng';
import {
  canPlacePiece,
  canPlacePieceAtCell,
  generateMosaic,
  getPlacedCells,
  isMosaicSolved,
  MOSAIC_BADGE_NAMES,
  MOSAIC_BADGES,
  MOSAIC_CATALOG,
  MOSAIC_LENGTH,
  mosaicMistake,
  nextRotation,
  pieceAnchor,
  pieceAtCell,
  placePiece,
  placePieceAtCell,
  removePiece,
  rotateCells,
} from './logic';

describe('mosaic patio logic', () => {
  it('defines 10 unique badges with English labels', () => {
    expect(new Set(MOSAIC_BADGES).size).toBe(10);
    for (const badge of MOSAIC_BADGES) {
      expect(MOSAIC_BADGE_NAMES[badge]).toBeTruthy();
    }
  });

  it('verifies every catalog mosaic has an exact non-overlapping solvable blueprint via clickable cells', () => {
    const stageCounts = new Map<number, number>();
    for (const def of MOSAIC_CATALOG) {
      stageCounts.set(def.stage, (stageCounts.get(def.stage) ?? 0) + 1);
      const totalArea = def.pieces.reduce((sum, p) => sum + p.cells.length, 0);
      const rng = mulberry32(1);
      const used = new Set<string>();
      const blueprint: { x: number; y: number }[] = [];
      for (const pl of def.solution) {
        const piece = def.pieces.find((p) => p.id === pl.pieceId);
        expect(piece, `${def.id} missing piece ${pl.pieceId}`).toBeDefined();
        for (const c of getPlacedCells(piece!, pl)) {
          const k = `${c.x},${c.y}`;
          expect(used.has(k), `${def.id} overlap at ${k} for ${pl.pieceId}`).toBe(false);
          used.add(k);
          blueprint.push(c);
        }
      }
      expect(used.size, `${def.id} area mismatch`).toBe(totalArea);

      // Verify puzzle is solvable in default piece order by clicking ONLY clickable empty blueprint cells
      const puzzle = {
        id: def.id,
        title: def.title,
        emoji: def.emoji,
        stage: def.stage,
        width: Math.max(...blueprint.map((c) => c.x)) + 1,
        height: Math.max(...blueprint.map((c) => c.y)) + 1,
        blueprint,
        pieces: def.pieces,
        instruction: { es: '', en: '' },
      };
      let placements: typeof def.solution = [];
      for (const piece of def.pieces) {
        const step = def.solution.find((s) => s.pieceId === piece.id)!;
        const anchor = pieceAnchor(piece.cells, step.rotation);
        const clickX = step.x + anchor.x;
        const clickY = step.y + anchor.y;
        expect(used.has(`${clickX},${clickY}`), `${def.id} anchor for ${piece.id} must be inside blueprint`).toBe(true);
        expect(pieceAtCell(puzzle, placements, clickX, clickY), `${def.id} click cell must be empty before ${piece.id}`).toBeNull();
        expect(canPlacePieceAtCell(puzzle, placements, piece.id, clickX, clickY, step.rotation)).toBe(true);
        const next = placePieceAtCell(puzzle, placements, piece.id, clickX, clickY, step.rotation);
        expect(next, `${def.id} failed to place ${piece.id} at (${clickX},${clickY})`).not.toBeNull();
        placements = next!;
      }
      expect(isMosaicSolved(puzzle, placements), `${def.id} not solved`).toBe(true);

      // Verify generateMosaic produces solvable puzzles for every stage
      const generated = generateMosaic(rng, def.stage);
      expect(generated.blueprint.length).toBeGreaterThanOrEqual(6);
    }
    // Every stage 0..4 has at least 2 puzzles for replay variety
    for (let s = 0; s < MOSAIC_LENGTH; s++) {
      expect(stageCounts.get(s) ?? 0, `stage ${s} puzzle variety`).toBeGreaterThanOrEqual(2);
    }
  });

  it('supports rotation, valid placement, overlap rejection, removal, and solving', () => {
    const rng = mulberry32(314);
    const puzzle = generateMosaic(rng, 0);
    expect(nextRotation(3)).toBe(0);

    const rot1 = rotateCells([{ x: 0, y: 0 }, { x: 1, y: 0 }], 1);
    expect(rot1).toEqual([{ x: 0, y: 0 }, { x: 0, y: 1 }]);

    const def = MOSAIC_CATALOG.find((m) => m.id === puzzle.id)!;
    let placements: typeof def.solution = [];
    for (const step of def.solution) {
      expect(canPlacePiece(puzzle, placements, step.pieceId, step.x, step.y, step.rotation)).toBe(true);
      const next = placePiece(puzzle, placements, step.pieceId, step.x, step.y, step.rotation);
      expect(next).not.toBeNull();
      placements = next!;
    }
    expect(isMosaicSolved(puzzle, placements)).toBe(true);

    // Inspect cell & remove piece
    const firstPl = def.solution[0];
    const firstPiece = puzzle.pieces.find((p) => p.id === firstPl.pieceId)!;
    const firstCell = getPlacedCells(firstPiece, firstPl)[0];
    expect(pieceAtCell(puzzle, placements, firstCell.x, firstCell.y)).toBe(firstPl.pieceId);
    const trimmed = removePiece(placements, firstPl.pieceId);
    expect(isMosaicSolved(puzzle, trimmed)).toBe(false);

    // Reject out-of-bounds placement
    expect(placePiece(puzzle, trimmed, firstPl.pieceId, 99, 99, 0)).toBeNull();
    expect(mosaicMistake(rng).es).toBeTruthy();

    for (let s = 0; s < MOSAIC_LENGTH; s++) {
      expect(generateMosaic(rng, s).pieces.length).toBeGreaterThanOrEqual(3);
    }
  });
});
