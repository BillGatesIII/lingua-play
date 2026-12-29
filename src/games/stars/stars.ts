import type { Page } from '../../pages/types';
import { diagnoseStarsMistake } from '../../shared/coach';
import { completeGameRound } from '../../shared/playBreak';
import { mulberry32, shuffle } from '../../shared/rng';
import { playNote, playSfx } from '../../shared/sfx';
import { createGameDirector } from '../../shared/speechDirector';
import { updateProgress } from '../../shared/storage';
import { speakEnglish } from '../../shared/voice';
import { Button, Panel } from '../../ui/components';
import { append, h } from '../../ui/dom';
import { renderKeepingFocus } from '../../ui/focus';
import { CharacterBubble, EndCard, GameHeader, StatusBanner } from '../../ui/gameShell';
import {
  COL_LETTERS,
  coordLabel,
  evaluateStars,
  generateStarPuzzle,
  isFixedStar,
  pointKey,
  STAR_BADGES,
  STAR_GRID_SIZE,
  STARS_LENGTH,
  starsMistake,
  toggleStarSelection,
  type StarPoint,
  type StarPuzzle,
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

export const starsPage: Page = (ctx) => {
  const rng = mulberry32((Date.now() ^ 0x99c031) >>> 0);
  const director = createGameDirector(rng);
  const roundBadges = shuffle(rng, STAR_BADGES).slice(0, STARS_LENGTH);

  let index = 0;
  let puzzle: StarPuzzle = generateStarPuzzle(rng, index);
  let selected: StarPoint[] = [];
  let solved = false;
  let closed = false;
  let message: string | null = null;
  const earned: string[] = [];

  const host = h('div', { class: 'world world--stars' });
  ctx.root.append(host);

  const firstOpenStarFocus = (): string => {
    for (let y = 0; y < STAR_GRID_SIZE; y++) {
      for (let x = 0; x < STAR_GRID_SIZE; x++) {
        if (!isFixedStar(puzzle, { x, y })) return `star-${x}-${y}`;
      }
    }
    return 'star-0-0';
  };

  function tapPoint(pt: StarPoint) {
    if (solved || closed || isFixedStar(puzzle, pt)) return;
    const wasSelected = selected.some((s) => pointKey(s) === pointKey(pt));
    selected = toggleStarSelection(puzzle, selected, pt);
    if (wasSelected) {
      playSfx('remove');
    } else {
      playNote(523.25 + (pt.x + pt.y) * 55, 0.18, 'sine');
    }
    message = null;
    draw(`star-${pt.x}-${pt.y}`);
  }

  function check(anchor?: HTMLElement) {
    if (solved || closed) return;
    const res = evaluateStars(puzzle, selected);
    if (res.solved) {
      solved = true;
      const badge = roundBadges[index % roundBadges.length];
      earned.push(badge);
      updateProgress((p) => {
        p.stars.charted += 1;
        if (!p.stars.badges.includes(badge)) p.stars.badges.push(badge);
      });
      playSfx('surprise');
      speakEnglish(director.celebrate(director.pickLine('stars-win', [
        `Sparkling! You lit up ${puzzle.name.en}!`,
        'Brilliant stargazing! Perfect symmetry!',
        'What a dazzling constellation!',
      ])), { anchor, mode: 'event' });
      message = `✨ ¡Constelación «${puzzle.name.es}» iluminada! Ganaste ${badge}.`;
      draw('next-stars');
      return;
    }

    playSfx('oops');
    const fb = starsMistake(rng, Boolean(puzzle.axis));
    const advice = diagnoseStarsMistake(puzzle, selected);
    speakEnglish(director.encourage(advice?.hint ?? fb.en, advice?.first), { anchor, mode: 'event' });
    message = fb.es;
    draw('check-stars');
  }

  function next() {
    if (!solved || closed) return;
    index++;
    director.nextPuzzle();
    if (index >= STARS_LENGTH) {
      closed = true;
      completeGameRound();
      playSfx('levelUp');
      speakEnglish(director.pickLine('stars-end', [
        'The whole night sky is glowing! Splendid work!',
        'You are a master astronomer!',
      ]), { mode: 'event' });
    } else {
      puzzle = generateStarPuzzle(rng, index);
      selected = [];
      solved = false;
      playSfx('step');
    }
    message = null;
    draw(closed ? 'play-again' : firstOpenStarFocus());
  }

  function buildSkyDome(): HTMLElement {
    const litSet = new Set([
      ...puzzle.fixedStars.map(pointKey),
      ...selected.map(pointKey),
    ]);
    const fixedSet = new Set(puzzle.fixedStars.map(pointKey));
    const selSet = new Set(selected.map(pointKey));

    const pad = 42;
    const step = 54;
    const size = pad * 2 + step * (STAR_GRID_SIZE - 1);
    const pos = (i: number) => pad + i * step;

    const svg = svgEl('svg', {
      viewBox: `0 0 ${size} ${size}`,
      class: 'stars-svg',
      'aria-hidden': 'true',
    });

    // Grid guide lines
    for (let i = 0; i < STAR_GRID_SIZE; i++) {
      svg.append(
        svgEl('line', { x1: pos(i), y1: pos(0), x2: pos(i), y2: pos(STAR_GRID_SIZE - 1), stroke: 'rgba(189,239,247,0.2)', 'stroke-width': 1.5 }),
        svgEl('line', { x1: pos(0), y1: pos(i), x2: pos(STAR_GRID_SIZE - 1), y2: pos(i), stroke: 'rgba(189,239,247,0.2)', 'stroke-width': 1.5 }),
        svgEl('text', { x: pos(i), y: 20, 'text-anchor': 'middle', fill: '#bdeff7', 'font-size': 13, 'font-weight': 900 }, COL_LETTERS[i]),
        svgEl('text', { x: 16, y: pos(i) + 5, 'text-anchor': 'middle', fill: '#bdeff7', 'font-size': 13, 'font-weight': 900 }, String(i + 1)),
      );
    }

    // Glowing symmetry mirror axis
    if (puzzle.axis) {
      if (puzzle.axis.kind === 'vertical') {
        const ax = pos(puzzle.axis.index);
        svg.append(svgEl('line', {
          x1: ax, y1: pos(0) - 14, x2: ax, y2: pos(STAR_GRID_SIZE - 1) + 14,
          stroke: '#38bdf8', 'stroke-width': 4, 'stroke-dasharray': '8 6',
        }));
      } else {
        const ay = pos(puzzle.axis.index);
        svg.append(svgEl('line', {
          x1: pos(0) - 14, y1: ay, x2: pos(STAR_GRID_SIZE - 1) + 14, y2: ay,
          stroke: '#38bdf8', 'stroke-width': 4, 'stroke-dasharray': '8 6',
        }));
      }
    }

    // Constellation lines where both ends are lit
    for (const [a, b] of puzzle.edges) {
      if (litSet.has(pointKey(a)) && litSet.has(pointKey(b))) {
        svg.append(svgEl('line', {
          x1: pos(a.x), y1: pos(a.y), x2: pos(b.x), y2: pos(b.y),
          stroke: solved ? '#ffd23f' : '#fef08a', 'stroke-width': solved ? 4.5 : 3, 'stroke-linecap': 'round',
        }));
      }
    }

    // Accessible clickable star buttons overlaid on the sky grid
    const buttons: HTMLElement[] = [];
    for (let y = 0; y < STAR_GRID_SIZE; y++) {
      for (let x = 0; x < STAR_GRID_SIZE; x++) {
        const pt = { x, y };
        const key = pointKey(pt);
        const fixed = fixedSet.has(key);
        const picked = selSet.has(key);
        const leftPct = (pos(x) / size) * 100;
        const topPct = (pos(y) / size) * 100;
        const label = coordLabel(pt);
        buttons.push(h('button', {
          type: 'button',
          class: `star-node ${fixed ? 'star-node--fixed' : ''} ${picked ? 'star-node--picked' : ''}`.trim(),
          style: `left:${leftPct}%;top:${topPct}%`,
          disabled: fixed || solved,
          'aria-pressed': fixed ? undefined : (picked ? 'true' : 'false'),
          'aria-label': fixed ? `Estrella fija ${label}` : `Estrella ${label}`,
          'data-focus': `star-${x}-${y}`,
          onclick: () => tapPoint(pt),
        }, fixed ? '⭐' : picked ? '🌟' : '·'));
      }
    }

    return h('div', { class: 'stars-dome' }, svg, ...buttons);
  }

  function draw(focusTarget?: string) {
    renderKeepingFocus(host, () => {
      const wrap = h('div', { class: 'game' });
      wrap.append(GameHeader({
        title: '🔭 Star Observatory',
        noun: 'Constelación',
        index,
        total: STARS_LENGTH,
      }));

      if (closed) {
        wrap.append(EndCard({
          tone: 'berry',
          title: '🌌 ¡Cielo lleno de estrellas!',
          art: h('p', { class: 'big-emoji', role: 'img', 'aria-label': 'estrellas' }, earned.join(' ')),
          body: 'Iluminaste todas las constelaciones del observatorio de Luna.',
          againLabel: 'Mirar el cielo otra vez',
          againVoice: 'Play again',
          againFocusKey: 'play-again',
          onAgain: () => ctx.refresh(),
          onBreakChange: (nextFocus) => draw(nextFocus),
        }));
        return wrap;
      }

      const needed = puzzle.targetStars.length;
      append(wrap, [
        CharacterBubble({
          emoji: '🦊',
          mood: solved ? '🌟' : '🔭',
          name: 'Luna la astrónoma',
          englishName: 'Luna the astronomer',
          text: puzzle.instruction.es,
          englishText: puzzle.instruction.en,
        }),
        Panel(`✨ ${puzzle.name.es} (${selected.length}/${needed} estrellas)`, [
          h('div', { class: 'stars-layout' },
            buildSkyDome(),
            h('div', { class: 'row' },
              Button('✨ Iluminar', {
                variant: 'primary',
                large: true,
                disabled: solved || selected.length === 0,
                focusKey: 'check-stars',
                onClick: (e) => check(e.currentTarget as HTMLElement),
              }),
              Button('🧹 Borrar', {
                variant: 'ghost',
                disabled: solved || selected.length === 0,
                onClick: () => {
                  selected = [];
                  playSfx('remove');
                  message = null;
                  draw(firstOpenStarFocus());
                },
              }))),
        ]),
        StatusBanner(message),
        solved
          ? Button('Siguiente constelación →', {
              onClick: next,
              large: true,
              focusKey: 'next-stars',
              voiceHover: 'Next constellation',
            })
          : null,
      ]);
      return wrap;
    }, focusTarget);
  }

  draw();
};
