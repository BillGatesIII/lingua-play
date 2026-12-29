import type { Page } from '../../pages/types';
import { diagnoseMelodyMistake } from '../../shared/coach';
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
  evaluateMelodyTap,
  generateMelody,
  MELODY_BADGES,
  MELODY_LENGTH,
  melodyMistake,
  SHELL_BY_ID,
  SHELL_NOTES,
  type MelodyPuzzle,
  type ShellNoteId,
} from './logic';

export const melodyPage: Page = (ctx) => {
  const rng = mulberry32((Date.now() ^ 0x51a7b3) >>> 0);
  const director = createGameDirector(rng);
  const roundBadges = shuffle(rng, MELODY_BADGES).slice(0, MELODY_LENGTH);

  let index = 0;
  let puzzle: MelodyPuzzle = generateMelody(rng, index);
  let played: ShellNoteId[] = [];
  let litShell: ShellNoteId | null = null;
  let litGen = 0;
  let playingDemo = false;
  let solved = false;
  let closed = false;
  let message: string | null = null;
  const earned: string[] = [];
  const timers = new Set<number>();
  let disposed = false;

  const host = h('div', { class: 'world world--melody' });
  ctx.root.append(host);

  const clearTimers = () => {
    for (const id of timers) window.clearTimeout(id);
    timers.clear();
  };

  const schedule = (fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      if (!disposed) fn();
    }, ms);
    timers.add(id);
  };

  function playDemo() {
    clearTimers();
    playingDemo = true;
    litShell = null;
    litGen += 1;
    played = [];
    message = null;
    draw();
    puzzle.demo.forEach((noteId, i) => {
      schedule(() => {
        litShell = noteId;
        playNote(SHELL_BY_ID[noteId].freq, 0.3);
        draw();
      }, 320 + i * 540);
      schedule(() => {
        if (litShell === noteId) {
          litShell = null;
          draw();
        }
      }, 320 + i * 540 + 340);
    });
    schedule(() => {
      playingDemo = false;
      litShell = null;
      const shouldFocus = !document.activeElement || document.activeElement === document.body || host.contains(document.activeElement);
      draw(shouldFocus ? `shell-${SHELL_NOTES[0].id}` : undefined);
    }, 320 + puzzle.demo.length * 540 + 140);
  }

  function tapShell(noteId: ShellNoteId, anchor?: HTMLElement) {
    if (playingDemo || solved || closed) return;
    const shell = SHELL_BY_ID[noteId];
    playNote(shell.freq, 0.28);

    const nextPlayed = [...played, noteId];
    const check = evaluateMelodyTap(puzzle, nextPlayed);
    if (check.status === 'wrong') {
      litShell = null;
      litGen += 1;
      played = [];
      playSfx('oops');
      const oops = melodyMistake(rng, puzzle.mode);
      const advice = diagnoseMelodyMistake(puzzle, check.wrongIndex, check.expected);
      speakEnglish(director.encourage(advice.hint, advice.first), { anchor, mode: 'event' });
      message = oops.text.es;
      draw('replay-demo');
      return;
    }

    played = nextPlayed;
    if (check.status === 'solved') {
      litShell = null;
      litGen += 1;
      solved = true;
      const badge = roundBadges[index % roundBadges.length];
      earned.push(badge);
      updateProgress((p) => {
        p.melody.played += 1;
        if (!p.melody.badges.includes(badge)) p.melody.badges.push(badge);
      });
      playSfx('surprise');
      speakEnglish(director.celebrate(director.pickLine('melody-win', [
        'Bravo! What a lovely melody!',
        'Splendid rhythm! The reef is singing!',
        'Spot on! Every note sparkled!',
      ])), { anchor, mode: 'event' });
      message = `🎵 ¡Melodía perfecta! Ganaste ${badge}.`;
      draw('next-melody');
      return;
    }

    const token = ++litGen;
    litShell = noteId;
    schedule(() => {
      if (litGen === token && litShell === noteId) {
        litShell = null;
        draw();
      }
    }, 240);
    message = null;
    draw(`shell-${noteId}`);
  }

  function next() {
    if (!solved || closed) return;
    index++;
    director.nextPuzzle();
    if (index >= MELODY_LENGTH) {
      closed = true;
      completeGameRound();
      playSfx('levelUp');
      speakEnglish(director.pickLine('melody-end', [
        'What a wonderful reef concert!',
        'Bravo! The whole ocean is applauding!',
      ]), { mode: 'event' });
      message = null;
      draw('play-again');
      return;
    }
    puzzle = generateMelody(rng, index);
    played = [];
    solved = false;
    message = null;
    playSfx('step');
    playDemo();
  }

  function draw(focusTarget?: string) {
    if (disposed) return;
    renderKeepingFocus(host, () => {
      const wrap = h('div', { class: 'game' });
      wrap.append(GameHeader({
        title: '🐚 Melody Reef',
        noun: 'Melodía',
        index,
        total: MELODY_LENGTH,
      }));

      if (closed) {
        wrap.append(EndCard({
          tone: 'sea',
          title: '🎶 ¡Concierto del arrecife completo!',
          art: h('p', { class: 'big-emoji', role: 'img', 'aria-label': 'instrumentos' }, earned.join(' ')),
          body: 'Coral y todos los peces aplauden tu oído musical. ¡Vuelve cuando quieras!',
          againLabel: 'Tocar otra vez',
          againVoice: 'Play again',
          againFocusKey: 'play-again',
          onAgain: () => {
            ctx.refresh();
          },
          onBreakChange: (nextFocus) => draw(nextFocus),
        }));
        return wrap;
      }

      const modeBadge = puzzle.mode === 'mirror'
        ? h('span', { class: 'melody-mode melody-mode--mirror' }, '🪞 ¡AL REVÉS!')
        : h('span', { class: 'melody-mode' }, '🎵 Eco musical');

      const slots = h(
        'div',
        { class: 'melody-slots', role: 'group', 'aria-label': 'Progreso de notas' },
        ...puzzle.expected.map((noteId, i) => {
          const filled = i < played.length;
          const note = SHELL_BY_ID[noteId];
          return h(
            'span',
            {
              class: filled ? 'melody-slot melody-slot--done' : 'melody-slot',
              style: filled ? `background:${note.hex}` : undefined,
              role: 'img',
              'aria-label': filled ? `Nota ${i + 1}: ${note.name.es} (${note.solfege})` : `Nota ${i + 1}: pendiente`,
            },
            filled ? note.emoji : String(i + 1),
          );
        }),
      );

      const keys = h(
        'div',
        { class: 'melody-keys', role: 'group', 'aria-label': 'Caracolas musicales' },
        ...SHELL_NOTES.map((s) => {
          const isLit = litShell === s.id;
          return h(
            'button',
            {
              type: 'button',
              class: `melody-key ${isLit ? 'melody-key--lit' : ''}`.trim(),
              style: `--shell-color:${s.hex}`,
              disabled: playingDemo || solved,
              'data-focus': `shell-${s.id}`,
              'aria-label': `${s.name.es} (${s.name.en})`,
              onclick: (e: MouseEvent) => tapShell(s.id, e.currentTarget as HTMLElement),
            },
            h('span', { class: 'melody-key__emoji', 'aria-hidden': 'true' }, s.emoji),
            h('span', { class: 'melody-key__note' }, s.solfege),
            h('span', { class: 'melody-key__name' }, s.name.es),
          );
        }),
      );

      append(wrap, [
        CharacterBubble({
          emoji: '🐙',
          mood: solved ? '🎶' : puzzle.mode === 'mirror' ? '🪞' : undefined,
          name: 'Coral el pulpo director',
          englishName: 'Coral the octopus conductor',
          text: puzzle.instruction.es,
          englishText: puzzle.instruction.en,
        }),
        Panel(`🐚 ${puzzle.songName.es}`, [
          h('div', { class: 'melody-bar' },
            modeBadge,
            slots,
            Button(playingDemo ? '🎵 Sonando…' : '🔊 Escuchar melodía', {
              variant: 'secondary',
              disabled: playingDemo || solved,
              focusKey: 'replay-demo',
              onClick: () => playDemo(),
            })),
          keys,
        ]),
        StatusBanner(message),
        solved
          ? Button('Siguiente melodía →', {
              onClick: next,
              large: true,
              focusKey: 'next-melody',
              voiceHover: 'Next melody',
            })
          : null,
      ]);
      return wrap;
    }, focusTarget);
  }

  draw();
  playDemo();

  return () => {
    disposed = true;
    clearTimers();
  };
};
