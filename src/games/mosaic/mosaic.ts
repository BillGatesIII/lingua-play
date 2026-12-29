import type { Page } from '../../pages/types';
import { diagnoseMosaicMistake } from '../../shared/coach';
import { completeGameRound } from '../../shared/playBreak';
import { mulberry32, shuffle } from '../../shared/rng';
import { playSfx } from '../../shared/sfx';
import { createGameDirector } from '../../shared/speechDirector';
import { updateProgress } from '../../shared/storage';
import { speakEnglish } from '../../shared/voice';
import { Button, Panel } from '../../ui/components';
import { append, h } from '../../ui/dom';
import { renderKeepingFocus } from '../../ui/focus';
import { CharacterBubble, EndCard, GameHeader, StatusBanner } from '../../ui/gameShell';
import {
  cellKey,
  generateMosaic,
  getPlacedCells,
  isMosaicSolved,
  MOSAIC_BADGES,
  MOSAIC_LENGTH,
  mosaicMistake,
  nextRotation,
  pieceAtCell,
  placePieceAtCell,
  removePiece,
  rotateCells,
  type MosaicPiece,
  type MosaicPlacement,
  type MosaicPuzzle,
  type Rotation,
} from './logic';

function renderPieceMini(piece: MosaicPiece, rotation: Rotation): HTMLElement {
  const cells = rotateCells(piece.cells, rotation);
  const w = Math.max(...cells.map((c) => c.x)) + 1;
  const height = Math.max(...cells.map((c) => c.y)) + 1;
  const cellSet = new Set(cells.map((c) => cellKey(c.x, c.y)));
  const grid = h('span', {
    class: 'mosaic-mini',
    style: `grid-template-columns:repeat(${w}, 0.9rem);grid-template-rows:repeat(${height}, 0.9rem)`,
    'aria-hidden': 'true',
  });
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < w; x++) {
      const filled = cellSet.has(cellKey(x, y));
      grid.append(h('span', {
        class: filled ? 'mosaic-mini__sq' : 'mosaic-mini__gap',
        style: filled ? `background:${piece.hex}` : undefined,
      }));
    }
  }
  return grid;
}

export const mosaicPage: Page = (ctx) => {
  const rng = mulberry32((Date.now() ^ 0x44f12a) >>> 0);
  const director = createGameDirector(rng);
  const roundBadges = shuffle(rng, MOSAIC_BADGES).slice(0, MOSAIC_LENGTH);

  let index = 0;
  let puzzle: MosaicPuzzle = generateMosaic(rng, index);
  let placements: MosaicPlacement[] = [];
  let selectedPieceId: string | null = puzzle.pieces[0]?.id ?? null;
  let rotation: Rotation = 0;
  let solved = false;
  let closed = false;
  let message: string | null = null;
  const earned: string[] = [];

  const host = h('div', { class: 'world world--mosaic' });
  ctx.root.append(host);

  const pickNextUnplaced = () => {
    const placedIds = new Set(placements.map((p) => p.pieceId));
    const nextPiece = puzzle.pieces.find((p) => !placedIds.has(p.id));
    selectedPieceId = nextPiece?.id ?? null;
    rotation = 0;
  };

  function rotateSelected(focusTarget?: string) {
    if (solved || closed || !selectedPieceId) return;
    rotation = nextRotation(rotation);
    playSfx('tick');
    speakEnglish('Rotate!', { mode: 'click' });
    draw(focusTarget);
  }

  function clickBoardCell(x: number, y: number, anchor?: HTMLElement) {
    if (solved || closed) return;
    const existing = pieceAtCell(puzzle, placements, x, y);
    if (existing) {
      placements = removePiece(placements, existing);
      selectedPieceId = existing;
      rotation = 0;
      playSfx('remove');
      message = null;
      draw(`mcell-${x}-${y}`);
      return;
    }

    if (!selectedPieceId) return;
    const updated = placePieceAtCell(puzzle, placements, selectedPieceId, x, y, rotation);
    if (!updated) {
      playSfx('oops');
      const fb = mosaicMistake(rng);
      const remaining = puzzle.pieces.length - placements.length;
      const advice = diagnoseMosaicMistake(puzzle, remaining);
      speakEnglish(director.encourage(advice.hint), { anchor, mode: 'event' });
      message = fb.es;
      draw(`mcell-${x}-${y}`);
      return;
    }

    placements = updated;
    playSfx('pop');
    message = null;

    if (isMosaicSolved(puzzle, placements)) {
      solved = true;
      selectedPieceId = null;
      const badge = roundBadges[index % roundBadges.length];
      earned.push(badge);
      updateProgress((p) => {
        p.mosaic.tiled += 1;
        if (!p.mosaic.badges.includes(badge)) p.mosaic.badges.push(badge);
      });
      playSfx('surprise');
      speakEnglish(director.celebrate(director.pickLine('mosaic-win', [
        `Magnificent mosaic! ${puzzle.title.en} is complete!`,
        'Spot on! Every single tile fits like magic!',
      ])), { anchor, mode: 'event' });
      message = `🧩 ¡Mosaico «${puzzle.title.es}» terminado! Ganaste ${badge}.`;
      draw('next-mosaic');
      return;
    }

    pickNextUnplaced();
    draw(selectedPieceId ? `mpiece-${selectedPieceId}` : undefined);
  }

  function next() {
    if (!solved || closed) return;
    index++;
    director.nextPuzzle();
    if (index >= MOSAIC_LENGTH) {
      closed = true;
      completeGameRound();
      playSfx('levelUp');
      speakEnglish(director.pickLine('mosaic-end', [
        'What a stunning courtyard of mosaics!',
        'Bravo! Gala loves your tile craft!',
      ]), { mode: 'event' });
    } else {
      puzzle = generateMosaic(rng, index);
      placements = [];
      selectedPieceId = puzzle.pieces[0]?.id ?? null;
      rotation = 0;
      solved = false;
      playSfx('step');
    }
    message = null;
    draw(closed ? 'play-again' : 'rotate-tile');
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (solved || closed || !selectedPieceId) return;
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key !== 'r' && e.key !== 'R') return;
    const t = e.target as Element | null;
    if (t?.closest?.('input,textarea,select,[contenteditable]')) return;
    e.preventDefault();
    rotateSelected();
  };
  document.addEventListener('keydown', onKeyDown);

  function draw(focusTarget?: string) {
    renderKeepingFocus(host, () => {
      const wrap = h('div', { class: 'game' });
      wrap.append(GameHeader({
        title: '🧩 Mosaic Patio',
        noun: 'Mosaico',
        index,
        total: MOSAIC_LENGTH,
      }));

      if (closed) {
        wrap.append(EndCard({
          tone: 'peach',
          title: '🏛️ ¡Patio de mosaicos completo!',
          art: h('p', { class: 'big-emoji', role: 'img', 'aria-label': 'mosaicos' }, earned.join(' ')),
          body: 'Gala la tortuga admira tus cinco mosaicos de cerámica.',
          againLabel: 'Crear más mosaicos',
          againVoice: 'Play again',
          againFocusKey: 'play-again',
          onAgain: () => ctx.refresh(),
          onBreakChange: (nextFocus) => draw(nextFocus),
        }));
        return wrap;
      }

      const blueprintSet = new Set(puzzle.blueprint.map((c) => cellKey(c.x, c.y)));
      const cellOwner = new Map<string, MosaicPiece>();
      for (const pl of placements) {
        const piece = puzzle.pieces.find((p) => p.id === pl.pieceId);
        if (!piece) continue;
        for (const c of getPlacedCells(piece, pl)) {
          cellOwner.set(cellKey(c.x, c.y), piece);
        }
      }

      const board = h('div', {
        class: 'mosaic-board',
        style: `grid-template-columns:repeat(${puzzle.width}, minmax(2.8rem, 3.8rem))`,
        role: 'group',
        'aria-label': `Tablero ${puzzle.title.es}`,
      });

      for (let y = 0; y < puzzle.height; y++) {
        for (let x = 0; x < puzzle.width; x++) {
          const key = cellKey(x, y);
          const inBp = blueprintSet.has(key);
          const owner = cellOwner.get(key);
          if (!inBp) {
            board.append(h('span', { class: 'mosaic-cell mosaic-cell--void', 'aria-hidden': 'true' }));
            continue;
          }
          board.append(h('button', {
            type: 'button',
            class: owner ? 'mosaic-cell mosaic-cell--filled' : 'mosaic-cell mosaic-cell--open',
            style: owner ? `background:${owner.hex}` : undefined,
            disabled: solved,
            'data-focus': `mcell-${x}-${y}`,
            'aria-label': owner
              ? `Casilla ${x + 1},${y + 1}: ${owner.name.es} (tocar para quitar)`
              : `Casilla libre ${x + 1},${y + 1}`,
            onclick: (e: MouseEvent) => clickBoardCell(x, y, e.currentTarget as HTMLElement),
          }, owner ? '◆' : ''));
        }
      }

      const placedIds = new Set(placements.map((p) => p.pieceId));
      const tray = h(
        'div',
        { class: 'mosaic-tray', role: 'group', 'aria-label': 'Piezas disponibles' },
        ...puzzle.pieces.map((p) => {
          const isPlaced = placedIds.has(p.id);
          const isSelected = selectedPieceId === p.id;
          return h(
            'button',
            {
              type: 'button',
              class: `mosaic-piece-btn ${isSelected ? 'mosaic-piece-btn--selected' : ''} ${isPlaced ? 'mosaic-piece-btn--placed' : ''}`.trim(),
              disabled: solved || isPlaced,
              'aria-pressed': isSelected ? 'true' : 'false',
              'aria-label': isSelected
                ? `${p.name.es}, rotación ${rotation * 90} grados (pulsar para girar)`
                : p.name.es,
              'data-focus': `mpiece-${p.id}`,
              onclick: () => {
                if (selectedPieceId === p.id) {
                  rotateSelected(`mpiece-${p.id}`);
                  return;
                }
                selectedPieceId = p.id;
                rotation = 0;
                playSfx('step');
                speakEnglish(p.name.en, { mode: 'click' });
                draw(`mpiece-${p.id}`);
              },
            },
            renderPieceMini(p, isSelected ? rotation : 0),
            h('span', { class: 'mosaic-piece-btn__lbl' }, p.name.es),
          );
        }),
      );

      append(wrap, [
        CharacterBubble({
          emoji: '🐢',
          mood: solved ? '✨' : puzzle.emoji,
          name: 'Gala la tortuga artesana',
          englishName: 'Gala the artisan turtle',
          text: puzzle.instruction.es,
          englishText: puzzle.instruction.en,
        }),
        Panel(`${puzzle.emoji} ${puzzle.title.es} · Área: ${puzzle.blueprint.length} cuadros`, [
          h('div', { class: 'mosaic-work' },
            board,
            h('div', { class: 'mosaic-controls' },
              tray,
              h('div', { class: 'row' },
                Button(`🔄 Girar 90° (${rotation * 90}°)`, {
                  variant: 'secondary',
                  disabled: solved || !selectedPieceId,
                  focusKey: 'rotate-tile',
                  ariaLabel: `Girar baldosa 90 grados, ángulo actual ${rotation * 90} grados`,
                  onClick: () => rotateSelected('rotate-tile'),
                }),
                Button('🧹 Limpiar', {
                  variant: 'ghost',
                  disabled: solved || placements.length === 0,
                  onClick: () => {
                    placements = [];
                    pickNextUnplaced();
                    playSfx('remove');
                    message = null;
                    draw(selectedPieceId ? `mpiece-${selectedPieceId}` : 'rotate-tile');
                  },
                })))),
        ]),
        StatusBanner(message),
        solved
          ? Button('Siguiente mosaico →', {
              onClick: next,
              large: true,
              focusKey: 'next-mosaic',
              voiceHover: 'Next mosaic',
            })
          : null,
      ]);
      return wrap;
    }, focusTarget);
  }

  draw();

  return () => {
    document.removeEventListener('keydown', onKeyDown);
  };
};
