import { diagnoseWordMistake } from '../../shared/coach';
import { completeGameRound } from '../../shared/playBreak';
import { mulberry32 } from '../../shared/rng';
import { playSfx } from '../../shared/sfx';
import { createGameDirector } from '../../shared/speechDirector';
import { updateProgress } from '../../shared/storage';
import { speakEnglish } from '../../shared/voice';
import type { Page } from '../../pages/types';
import { Button, Panel, SpeakButton } from '../../ui/components';
import { append, h } from '../../ui/dom';
import { renderKeepingFocus } from '../../ui/focus';
import { CharacterBubble, EndCard, GameHeader, StatusBanner } from '../../ui/gameShell';
import {
  WORD_ROUND_LENGTH, generateWordPuzzle, isWordSolved, selectedWord, wordLetterCount, wordMistake,
  type WordPuzzle,
} from './logic';

export const wordsPage: Page = (ctx) => {
  const rng = mulberry32((Date.now() ^ 0x94d049bb) >>> 0);
  const director = createGameDirector(rng);
  let index = 0;
  let usedEmojis: string[] = [];
  let puzzle: WordPuzzle = generateWordPuzzle(rng, index, 'en', usedEmojis);
  let selected: number[] = [];
  let solved = false;
  let closed = false;
  let message: string | null = null;
  const solvedWords: string[] = [];
  const host = h('div', { class: 'world world--words' });
  ctx.root.append(host);

  function selectTile(id: number) {
    if (solved || closed) return;
    if (!selected.includes(id) && selected.length < wordLetterCount(puzzle, 'en')) {
      selected = [...selected, id];
      message = null;
      playSfx('pop');
      const full = selected.length === wordLetterCount(puzzle, 'en');
      const nextTile = puzzle.tiles.find((tile) => !selected.includes(tile.id));
      draw(full ? 'check-word' : nextTile ? `tile-${nextTile.id}` : undefined);
    }
  }

  function removeTile(id: number) {
    if (solved || closed) return;
    selected = selected.filter((tileId) => tileId !== id);
    message = null;
    playSfx('remove');
    draw(`tile-${id}`);
  }

  function checkWord(anchor?: HTMLElement) {
    if (solved || closed) return;
    if (isWordSolved(puzzle, selected, 'en')) {
      solved = true;
      usedEmojis = [...usedEmojis, puzzle.emoji];
      solvedWords.push(`${puzzle.emoji} ${puzzle.answer.en}`);
      updateProgress((p) => {
        p.words.solved += 1;
        if (!p.words.badges.includes(puzzle.emoji)) p.words.badges.push(puzzle.emoji);
      });
      playSfx('surprise');
      speakEnglish(director.celebrate(puzzle.answer.en), { anchor, mode: 'event' });
      message = `¡Palabra encontrada! «${puzzle.answer.en}» = ${puzzle.answer.es} 🎉`;
    } else {
      playSfx('oops');
      const attempt = selectedWord(puzzle, selected);
      const mistake = wordMistake(attempt, rng);
      const advice = diagnoseWordMistake(puzzle, attempt, 'en');
      speakEnglish(director.encourage(advice.hint, mistake.en), { anchor, mode: 'event' });
      message = mistake.es;
    }
    draw(solved ? 'next-word' : undefined);
  }

  function next() {
    if (!solved || closed) return;
    index++;
    director.nextPuzzle();
    if (index >= WORD_ROUND_LENGTH) {
      closed = true;
      completeGameRound();
      playSfx('levelUp');
      speakEnglish(director.pickLine('words-end', [
        'Word workshop complete! Great work!',
        'Splendid spelling! Every word cracked!',
        'Brilliant job with all those letters!',
        'Marvellous! Berta the owl is impressed!',
      ]), { mode: 'event' });
    } else {
      puzzle = generateWordPuzzle(rng, index, 'en', usedEmojis);
      selected = [];
      solved = false;
      playSfx('step');
      speakEnglish(director.pickLine('next-word', [
        puzzle.answer.en,
        `New word: ${puzzle.answer.en}!`,
        `Next up: ${puzzle.answer.en}!`,
      ]), { mode: 'event' });
    }
    message = null;
    draw(closed ? 'play-again' : `tile-${puzzle.tiles[0].id}`);
  }

  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || solved || closed) return;
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.key === 'Backspace' && selected.length > 0) {
      e.preventDefault();
      removeTile(selected[selected.length - 1]);
      return;
    }
    if (e.key === 'Enter' && selected.length === wordLetterCount(puzzle, 'en')) {
      const target = e.target instanceof Element ? e.target : null;
      if (e.defaultPrevented || target?.closest('button, a, [role="button"]')) return;
      e.preventDefault();
      checkWord();
      return;
    }
    if (e.key.length === 1 && /^[a-zA-Z]$/.test(e.key)) {
      const ch = e.key.toLowerCase();
      const match = puzzle.tiles.find((t) => !selected.includes(t.id) && t.letter.toLowerCase() === ch);
      if (match) {
        e.preventDefault();
        selectTile(match.id);
      }
    }
  };
  document.addEventListener('keydown', onKey);

  function draw(focusTarget?: string) {
    renderKeepingFocus(host, () => {
      const wrap = h('div', { class: 'game' });
      wrap.append(GameHeader({
        title: '🔤 Word Workshop',
        noun: 'Palabra',
        index, total: WORD_ROUND_LENGTH,
      }));

      if (closed) {
        wrap.append(EndCard({
          tone: 'sea',
          title: '¡Taller de palabras terminado! ✨',
          art: h('p', { class: 'big-emoji' }, solvedWords.join(' · ')),
          body: '¡Buen trabajo con esas palabras en inglés! Vuelve cuando quieras.',
          againLabel: 'Otra vez',
          againVoice: 'Play again',
          againFocusKey: 'play-again',
          onAgain: () => {
            ctx.refresh();
            ctx.root.querySelector<HTMLElement>('[data-focus^="tile-"]')?.focus();
          },
          onBreakChange: (nextFocus) => draw(nextFocus),
        }));
        return wrap;
      }

      const targetLen = wordLetterCount(puzzle, 'en');
      const wordParts = puzzle.answer.en.trim().split(/\s+/);
      const breakAfter = new Set<number>();
      let accLen = 0;
      for (let wi = 0; wi < wordParts.length - 1; wi++) {
        accLen += wordParts[wi].length;
        breakAfter.add(accLen - 1);
      }
      const answer = selectedWord(puzzle, selected);
      const slots: HTMLElement[] = [];
      for (let slotIdx = 0; slotIdx < targetLen; slotIdx++) {
        const tileId = selected[slotIdx];
        if (tileId === undefined) {
          slots.push(h('span', { class: 'letter-slot letter-slot--empty', 'aria-hidden': 'true' }, '_'));
        } else {
          const tile = puzzle.tiles.find((t) => t.id === tileId)!;
          slots.push(Button(tile.letter.toUpperCase(), {
            variant: 'ghost', className: 'letter-tile letter-tile--selected', disabled: solved,
            focusKey: `slot-${slotIdx}`,
            ariaLabel: `Quitar letra ${tile.letter}`,
            onClick: () => removeTile(tileId),
          }));
        }
        if (breakAfter.has(slotIdx)) {
          slots.push(h('span', { class: 'letter-slot letter-slot--gap', 'aria-hidden': 'true' }, '·'));
        }
      }

      const tiles = puzzle.tiles.map((tile) => Button(tile.letter.toUpperCase(), {
        variant: 'secondary', className: 'letter-tile',
        disabled: solved || selected.includes(tile.id) || selected.length >= targetLen,
        focusKey: `tile-${tile.id}`,
        ariaLabel: `Letra ${tile.letter}`,
        onClick: () => selectTile(tile.id),
      }));

      const picBtn = SpeakButton(puzzle.emoji, {
        english: puzzle.answer.en,
        className: 'word-picture-btn',
        ariaLabel: `${puzzle.emoji} ${puzzle.clue.es} (escuchar palabra)`,
      });

      const lengthHint = wordParts.length > 1
        ? `${wordParts.length} palabras · ${wordParts.map((w) => w.length).join(' + ')} letras (en inglés)`
        : `${targetLen} letras (en inglés)`;

      append(wrap, [
        CharacterBubble({
          emoji: '🦉',
          mood: solved ? puzzle.emoji : undefined,
          name: 'Berta el búho',
          englishName: 'Berta the owl',
          text: puzzle.clue.es,
          englishText: `${puzzle.answer.en}. ${puzzle.clue.en}`,
        }),
        h('div', { class: 'cols cols--map' },
          Panel('🧩 Dibujo secreto', [
            picBtn,
            h('p', { class: 'muted' }, `🇪🇸 ${puzzle.answer.es} · ${lengthHint}`),
          ]),
          Panel('🔠 Forma la palabra en inglés', [
            h('span', {
              class: 'sr-only',
              'aria-live': 'polite',
              'data-live': 'answer',
            }, answer ? answer.toUpperCase().split('').join(' ') : 'Ninguna letra seleccionada'),
            h('div', {
              class: 'word-answer',
              role: 'group',
              'aria-label': 'Palabra formada',
            }, ...slots),
            h('div', { class: 'letter-rack' }, ...tiles),
            h('p', { class: 'muted' }, 'Toca las letras o escríbelas con el teclado.'),
            solved
              ? null
              : Button('¡Comprobar!', {
                  onClick: (e) => checkWord(e.currentTarget as HTMLElement),
                  disabled: selected.length !== targetLen,
                  large: true,
                  focusKey: 'check-word',
                  voiceHover: 'Check!',
                }),
          ])),
        StatusBanner(message),
        solved
          ? Button('Siguiente palabra →', {
              onClick: next,
              large: true,
              focusKey: 'next-word',
              voiceHover: 'Next word',
            })
          : null,
      ]);
      return wrap;
    }, focusTarget);
  }

  draw();
  return () => document.removeEventListener('keydown', onKey);
};
