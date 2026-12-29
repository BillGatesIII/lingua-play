import { applyWorldCode, encodeWorldCode } from '../../shared/albumCode';
import { GEAR_CATALOG } from '../../shared/gear';
import { loadProfile } from '../../shared/profile';
import { rewardEmojiEnglish, rewardShelfTotal, type RewardShelf } from '../../shared/rewards';
import { playSfx } from '../../shared/sfx';
import { loadProgress, type Progress } from '../../shared/storage';
import { Button, SpeakButton } from '../../ui/components';
import { h } from '../../ui/dom';

const SHELVES: readonly { kind: RewardShelf; title: string; icon: string; items: (p: Progress) => string[] }[] = [
  { kind: 'market', title: 'Mercado', icon: '🛒', items: (p) => p.market.stickers },
  { kind: 'compass', title: 'Brújula', icon: '🧭', items: (p) => p.compass.treasures },
  { kind: 'colors', title: 'Camaleón', icon: '🎨', items: (p) => p.colors.colours },
  { kind: 'recipe', title: 'Cocina', icon: '🍳', items: (p) => p.recipe.dishes },
  { kind: 'station', title: 'Estación', icon: '🚂', items: (p) => p.station.stamps },
  { kind: 'detective', title: 'Detective', icon: '🔎', items: (p) => p.detective.badges },
  { kind: 'words', title: 'Palabras', icon: '🔤', items: (p) => p.words.badges },
  { kind: 'garden', title: 'Jardín', icon: '🌷', items: (p) => p.garden.flowers },
  { kind: 'melody', title: 'Arrecife', icon: '🐚', items: (p) => p.melody.badges },
  { kind: 'balance', title: 'Balanzas', icon: '⚖️', items: (p) => p.balance.badges },
  { kind: 'stars', title: 'Estrellas', icon: '🔭', items: (p) => p.stars.badges },
  { kind: 'mosaic', title: 'Mosaicos', icon: '🧩', items: (p) => p.mosaic.badges },
];

export interface AlbumModalOptions {
  onCodeLoaded(): void;
  onClose(): void;
}

export function createAlbumModal(opts: AlbumModalOptions): HTMLElement {
  let codeInput = '';
  let statusText = '';
  let statusOk = true;
  let copied = false;

  const backdrop = h('div', {
    class: 'world-modal-backdrop',
    onclick: (e: MouseEvent) => { if (e.target === backdrop) opts.onClose(); },
  });

  const render = () => {
    const progress = loadProgress();
    const profile = loadProfile();
    const worldCode = encodeWorldCode(progress, profile);

    const inputEl = h('input', {
      type: 'text',
      class: 'code-box__input',
      value: codeInput,
      placeholder: 'Ej: LP2-... o LP1-...',
      autocomplete: 'off',
      spellcheck: 'false',
      oninput: (e: Event) => { codeInput = (e.currentTarget as HTMLInputElement).value; },
    }) as HTMLInputElement;

    const card = h('div', { class: 'wm-card album-card', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Álbum y código de la isla' },
      h('div', { class: 'wm-head' },
        h('h2', {}, '🏆 Álbum de Isla Lingua'),
        Button('✖', { variant: 'ghost', className: 'btn--mini', ariaLabel: 'Cerrar álbum', onClick: opts.onClose })),
      h('p', { class: 'muted' }, `🎒 Equipo: ${profile.unlockedGear.length}/${GEAR_CATALOG.length} · ⭐ Misiones: ${profile.questsCompleted}`),
      h('div', { class: 'album-grid' },
        ...SHELVES.map((s) => {
          const items = s.items(progress);
          const total = rewardShelfTotal(s.kind);
          return h('div', { class: 'album-shelf' },
            h('div', { class: 'album-shelf__head' },
              h('span', {}, `${s.icon} ${s.title}`),
              h('strong', {}, `${items.length}/${total}`)),
            h('div', { class: 'badge-row' },
              ...items.map((emoji) => {
                const en = rewardEmojiEnglish(s.kind, emoji) ?? '';
                return en
                  ? SpeakButton(emoji, { english: en, className: 'badge-chip', ariaLabel: `${emoji} (${en})` })
                  : h('span', { class: 'big-emoji' }, emoji);
              }),
              items.length === 0 ? h('span', { class: 'muted' }, '—') : null));
        })),
      h('div', { class: 'code-box' },
        h('div', { class: 'code-box__section' },
          h('p', { class: 'code-box__label' }, '🎟️ Tu código LP2- (personaje + equipo + pegatinas)'),
          h('div', { class: 'code-box__row' },
            h('code', { class: 'code-box__value' }, worldCode),
            Button(copied ? '✅ ¡Copiado!' : '📋 Copiar', {
              variant: 'ghost',
              className: 'btn--mini',
              onClick: () => {
                playSfx('pop');
                if (navigator.clipboard?.writeText) {
                  void navigator.clipboard.writeText(worldCode).then(() => {
                    copied = true;
                    render();
                  });
                }
              },
            }))),
        h('form', {
          class: 'code-box__section code-box__form',
          onsubmit: (e: Event) => {
            e.preventDefault();
            codeInput = inputEl.value;
            const res = applyWorldCode(codeInput);
            if (res.ok) {
              playSfx('levelUp');
              statusOk = true;
              statusText = `🎉 ¡Cargado! +${res.addedCount} pegatinas, +${res.addedGearCount} equipo.`;
              codeInput = '';
              opts.onCodeLoaded();
            } else {
              playSfx('oops');
              statusOk = false;
              statusText = 'Código inválido. Revisa e inténtalo de nuevo.';
            }
            render();
          },
        },
          h('label', { class: 'code-box__label' }, '¿Tienes un código LP2- o LP1-?'),
          h('div', { class: 'code-box__row' },
            inputEl,
            h('button', { type: 'submit', class: 'btn btn--primary btn--mini' }, '✨ Cargar')),
          statusText
            ? h('p', { class: statusOk ? 'code-box__status code-box__status--ok' : 'code-box__status code-box__status--err' }, statusText)
            : null)),
    );

    backdrop.replaceChildren(card);
  };

  render();
  return backdrop;
}
