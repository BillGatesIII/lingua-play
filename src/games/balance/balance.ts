import type { Page } from '../../pages/types';
import { diagnoseBalanceMistake } from '../../shared/coach';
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
  BALANCE_BADGES,
  BALANCE_LENGTH,
  balanceDiff,
  balanceMistake,
  beamTiltNormalized,
  generateBalance,
  isBalanced,
  sumWeights,
  WEIGHT_DENOMS,
  type BalancePuzzle,
  type WeightDenom,
} from './logic';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
  text?: string,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (text !== undefined) el.textContent = text;
  return el;
}

function buildScaleSvg(puzzle: BalancePuzzle, added: readonly number[]): SVGSVGElement {
  const tilt = beamTiltNormalized(puzzle, added);
  const angleDeg = tilt * 14;
  const balanced = isBalanced(puzzle, added);
  const svg = svgEl('svg', {
    viewBox: '0 0 360 190',
    class: 'balance-svg',
    role: 'img',
    'aria-label': balanced ? 'Balanza equilibrada' : tilt < 0 ? 'Platillo izquierdo más pesado' : 'Platillo derecho más pesado',
  });

  // Wooden base & pillar
  svg.append(
    svgEl('rect', { x: 115, y: 162, width: 130, height: 18, rx: 8, fill: '#9a6539', stroke: '#1f1b3d', 'stroke-width': 3 }),
    svgEl('rect', { x: 170, y: 52, width: 20, height: 112, rx: 6, fill: '#c98e4c', stroke: '#1f1b3d', 'stroke-width': 3 }),
    svgEl('circle', { cx: 180, cy: 52, r: 12, fill: balanced ? '#2f9e44' : '#ffd23f', stroke: '#1f1b3d', 'stroke-width': 3 }),
  );

  // Rotating beam & hanging pans
  const beamGroup = svgEl('g', { transform: `rotate(${angleDeg} 180 52)` });
  beamGroup.append(
    svgEl('rect', { x: 52, y: 45, width: 256, height: 14, rx: 7, fill: '#f5a800', stroke: '#1f1b3d', 'stroke-width': 3 }),
    // Pointer triangle
    svgEl('polygon', { points: '180,32 172,46 188,46', fill: balanced ? '#2f9e44' : '#ff6b6b', stroke: '#1f1b3d', 'stroke-width': 2.5 }),
    // Left chains & pan
    svgEl('line', { x1: 72, y1: 59, x2: 52, y2: 116, stroke: '#1f1b3d', 'stroke-width': 2.5 }),
    svgEl('line', { x1: 72, y1: 59, x2: 92, y2: 116, stroke: '#1f1b3d', 'stroke-width': 2.5 }),
    svgEl('path', { d: 'M36 116 Q72 136 108 116 Z', fill: '#ffd23f', stroke: '#1f1b3d', 'stroke-width': 3 }),
    // Right chains & pan
    svgEl('line', { x1: 288, y1: 59, x2: 268, y2: 116, stroke: '#1f1b3d', 'stroke-width': 2.5 }),
    svgEl('line', { x1: 288, y1: 59, x2: 308, y2: 116, stroke: '#1f1b3d', 'stroke-width': 2.5 }),
    svgEl('path', { d: 'M252 116 Q288 136 324 116 Z', fill: '#ffd23f', stroke: '#1f1b3d', 'stroke-width': 3 }),
  );

  // Left cargo icons stacked cleanly so labels never clip off the left edge
  const leftLines = puzzle.leftItems.map((it) =>
    `${it.count > 1 ? `${it.count}×` : ''}${it.emoji}${it.unitWeight !== null ? ` ${it.unitWeight}kg` : ' (?)'}`,
  );
  leftLines.forEach((line, i) => {
    const y = 108 - (leftLines.length - 1 - i) * 16;
    beamGroup.append(
      svgEl('text', {
        x: 72,
        y,
        'text-anchor': 'middle',
        'font-size': 13,
        'font-weight': 900,
        fill: '#1f1b3d',
      }, line),
    );
  });

  // Right total badge
  const rightTotal = puzzle.rightFixedTotal + sumWeights(added);
  beamGroup.append(
    svgEl('text', {
      x: 288,
      y: 108,
      'text-anchor': 'middle',
      'font-size': 16,
      'font-weight': 900,
      fill: '#1f1b3d',
    }, `${rightTotal} kg`),
  );

  svg.append(beamGroup);
  return svg;
}

export const balancePage: Page = (ctx) => {
  const rng = mulberry32((Date.now() ^ 0x72b4e1) >>> 0);
  const director = createGameDirector(rng);
  const roundBadges = shuffle(rng, BALANCE_BADGES).slice(0, BALANCE_LENGTH);

  let index = 0;
  let puzzle: BalancePuzzle = generateBalance(rng, index);
  let weights: WeightDenom[] = [];
  let solved = false;
  let closed = false;
  let message: string | null = null;
  const earned: string[] = [];

  const host = h('div', { class: 'world world--balance' });
  ctx.root.append(host);

  function addWeight(denom: WeightDenom) {
    if (solved || closed || weights.length >= 10) return;
    weights = [...weights, denom];
    playSfx('coin');
    speakEnglish(`${denom} ${denom === 1 ? 'kilogram' : 'kilograms'}`, { mode: 'click' });
    message = weights.length >= 10 ? '🏋️ Platillo lleno (máximo 10 pesas). Comprueba o quita alguna pesa.' : null;
    draw(weights.length >= 10 ? 'check-balance' : `w-${denom}`);
  }

  function removeWeightAt(idx: number) {
    if (solved || closed) return;
    weights = weights.filter((_, i) => i !== idx);
    playSfx('remove');
    message = null;
    draw('check-balance');
  }

  function check(anchor?: HTMLElement) {
    if (solved || closed) return;
    if (isBalanced(puzzle, weights)) {
      solved = true;
      const badge = roundBadges[index % roundBadges.length];
      earned.push(badge);
      updateProgress((p) => {
        p.balance.weighed += 1;
        if (!p.balance.badges.includes(badge)) p.balance.badges.push(badge);
      });
      playSfx('surprise');
      speakEnglish(director.celebrate(director.pickLine('balance-win', [
        'Perfect balance! Spot on!',
        'Level as a pancake! Brilliant work!',
        'Balanced! Tito is thrilled!',
      ])), { anchor, mode: 'event' });
      message = `⚖️ ¡Balanza nivelada! ${puzzle.leftTotal} kg exactos. Ganaste ${badge}.`;
      draw('next-balance');
      return;
    }

    const diff = balanceDiff(puzzle, weights);
    playSfx('oops');
    const fb = balanceMistake(diff, rng);
    const advice = diagnoseBalanceMistake(puzzle, weights);
    speakEnglish(director.encourage(advice?.hint ?? fb.en, advice?.first), { anchor, mode: 'event' });
    message = fb.es;
    draw('check-balance');
  }

  function next() {
    if (!solved || closed) return;
    index++;
    director.nextPuzzle();
    if (index >= BALANCE_LENGTH) {
      closed = true;
      completeGameRound();
      playSfx('levelUp');
      speakEnglish(director.pickLine('balance-end', [
        'Brilliant engineering! Every scale is balanced!',
        'Marvellous work in the workshop!',
      ]), { mode: 'event' });
    } else {
      puzzle = generateBalance(rng, index);
      weights = [];
      solved = false;
      playSfx('step');
    }
    message = null;
    draw(closed ? 'play-again' : 'w-5');
  }

  function draw(focusTarget?: string) {
    renderKeepingFocus(host, () => {
      const wrap = h('div', { class: 'game' });
      wrap.append(GameHeader({
        title: '⚖️ Balance Workshop',
        noun: 'Balanza',
        index,
        total: BALANCE_LENGTH,
      }));

      if (closed) {
        wrap.append(EndCard({
          tone: 'sun',
          title: '⚙️ ¡Taller completado!',
          art: h('p', { class: 'big-emoji', role: 'img', 'aria-label': 'herramientas' }, earned.join(' ')),
          body: 'Equilibraste todas las balanzas del taller de Tito. ¡Qué puntería matemática!',
          againLabel: 'Pesar otra vez',
          againVoice: 'Play again',
          againFocusKey: 'play-again',
          onAgain: () => ctx.refresh(),
          onBreakChange: (nextFocus) => draw(nextFocus),
        }));
        return wrap;
      }

      const leftDesc = puzzle.leftItems.map((it) =>
        `${it.emoji.repeat(it.count)} ${it.unitWeight !== null ? (it.count > 1 ? `(${it.count} × ${it.unitWeight} kg)` : `${it.unitWeight} kg`) : '(?)'}`,
      ).join(' + ');

      const placedChips = weights.length > 0
        ? h('div', { class: 'coins-placed' }, ...weights.map((w, i) => Button(`🏋️ ${w} kg ×`, {
            variant: 'ghost',
            className: 'coin-chip',
            disabled: solved,
            ariaLabel: `Quitar pesa de ${w} kilos`,
            onClick: () => removeWeightAt(i),
          })))
        : h('p', { class: 'muted' }, 'Toca las pesas de latón para ponerlas en el platillo derecho.');

      append(wrap, [
        CharacterBubble({
          emoji: '🦫',
          mood: solved ? '⚖️' : undefined,
          name: 'Tito el castor',
          englishName: 'Tito the beaver',
          text: puzzle.instruction.es,
          englishText: puzzle.instruction.en,
        }),
        Panel('⚖️ Balanza del taller', [
          puzzle.clue ? h('p', { class: 'balance-clue' }, `💡 ${puzzle.clue.es}`) : null,
          h('div', { class: 'balance-stage' },
            buildScaleSvg(puzzle, weights),
            h('div', { class: 'balance-info' },
              h('p', { class: 'balance-pan-readout' }, `⬅️ Izquierda: ${leftDesc}`),
              puzzle.rightFixedTotal > 0
                ? h('p', { class: 'balance-pan-readout' }, `🪨 Fija a la derecha: ${puzzle.rightFixedTotal} kg`)
                : null,
              h('p', { class: 'balance-pan-readout' }, `➡️ Tus pesas: ${sumWeights(weights)} kg`),
              placedChips,
              h('div', { class: 'coins' },
                ...WEIGHT_DENOMS.map((d) => Button(`${d} kg`, {
                  variant: 'secondary',
                  className: 'coin balance-weight',
                  disabled: solved || weights.length >= 10,
                  focusKey: `w-${d}`,
                  ariaLabel: `Añadir pesa de ${d} kilos`,
                  onClick: () => addWeight(d),
                }))),
              h('div', { class: 'row' },
                Button('⚖️ Comprobar', {
                  variant: 'primary',
                  large: true,
                  disabled: solved,
                  focusKey: 'check-balance',
                  onClick: (e) => check(e.currentTarget as HTMLElement),
                }),
                Button('🧹 Vaciar', {
                  variant: 'ghost',
                  disabled: solved || weights.length === 0,
                  onClick: () => {
                    weights = [];
                    playSfx('remove');
                    message = null;
                    draw('w-5');
                  },
                })))),
        ]),
        StatusBanner(message),
        solved
          ? Button('Siguiente balanza →', {
              onClick: next,
              large: true,
              focusKey: 'next-balance',
              voiceHover: 'Next scale',
            })
          : null,
      ]);
      return wrap;
    }, focusTarget);
  }

  draw();
};
