import { GEAR_CATALOG, GEAR_SLOT_LABELS, gearUnlockHint, type GearId, type GearSlot } from '../../shared/gear';
import {
  CLOTHING_COLORS,
  HAIR_COLORS,
  HAIR_STYLES,
  loadProfile,
  OUTFIT_STYLES,
  PARROT_SCHEMES,
  SKIN_TONES,
  updateProfile,
  type HairStyle,
  type OutfitStyle,
  type PlayerProfile,
} from '../../shared/profile';
import { playSfx } from '../../shared/sfx';
import { speakEnglish } from '../../shared/voice';
import { Button } from '../../ui/components';
import { h, svg } from '../../ui/dom';

function makeSpinIcon(dir: 'left' | 'right'): SVGSVGElement {
  const path = dir === 'left'
    ? 'M9 7H4V2M4.5 7A8 8 0 1 1 5.1 16.2'
    : 'M15 7h5V2M19.5 7a8 8 0 1 0-.6 9.2';
  return svg('svg', {
    class: 'wd-spin-icon',
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '2.6',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
    focusable: 'false',
  }, svg('path', { d: path }));
}

function makeSpinButton(opts: {
  dir: 'left' | 'right';
  className: string;
  ariaLabel: string;
  focusKey?: string;
  onClick: () => void;
}): HTMLButtonElement {
  const btn = h('button', {
    type: 'button',
    class: opts.className,
    draggable: 'false',
    'data-focus': opts.focusKey,
    'aria-label': opts.ariaLabel,
    onclick: () => opts.onClick(),
  }, makeSpinIcon(opts.dir));
  btn.addEventListener('dragstart', (e) => e.preventDefault());
  btn.addEventListener('selectstart', (e) => e.preventDefault());
  return btn;
}

const HAIR_LABELS: Record<HairStyle, string> = {
  short: 'Corto',
  bob: 'Melena',
  long: 'Largo',
  ponytail: 'Coleta',
  pigtails: 'Dos coletas',
  braids: 'Trenzas',
  curly: 'Rizado',
  spiky: 'Punta',
};

const OUTFIT_LABELS: Record<OutfitStyle, string> = {
  tshirt: 'Camiseta',
  hoodie: 'Sudadera',
  dress: 'Vestido',
  overalls: 'Peto',
};

const PARROT_LABELS = ['Tropical', 'Océano', 'Baya', 'Coral', 'Sol'];

export interface AvatarModalOptions {
  onChange(profile: PlayerProfile): void;
  onSpin(deltaYaw: number): void;
  onClose(): void;
}

type LookCategory = 'piel' | 'pelo' | 'ropa' | 'gafas' | 'loro';
type MobileCategory = LookCategory | 'equipo';

const MOBILE_CATS: readonly { id: MobileCategory; label: string }[] = [
  { id: 'piel', label: 'Piel' },
  { id: 'pelo', label: 'Pelo' },
  { id: 'ropa', label: 'Ropa' },
  { id: 'gafas', label: 'Gafas' },
  { id: 'loro', label: '🦜 Loro' },
  { id: 'equipo', label: '🎒 Equipo' },
];

export const BOTTOM_SHEET_MEDIA = '(max-width: 720px) and (min-height: 480px)';

export type AvatarDrawerElement = HTMLElement & { dispose(): void };

export function createAvatarDrawer(opts: AvatarModalOptions): AvatarDrawerElement {
  let tab: 'look' | 'gear' = 'look';
  let mobileCat: MobileCategory = 'piel';
  let lastLookCat: LookCategory = 'piel';
  const shell = h('div', {
    class: 'world-drawer-shell',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': 'Vestidor de personaje',
  });
  const wrap = h('aside', {
    class: 'world-drawer',
  });

  const spinLeftBtn = makeSpinButton({
    dir: 'left',
    className: 'btn btn--secondary wd-spin-btn',
    ariaLabel: 'Girar personaje izquierda',
    onClick: () => {
      playSfx('pop');
      opts.onSpin(-0.65);
    },
  });

  const spinRightBtn = makeSpinButton({
    dir: 'right',
    className: 'btn btn--secondary wd-spin-btn',
    ariaLabel: 'Girar personaje derecha',
    onClick: () => {
      playSfx('pop');
      opts.onSpin(0.65);
    },
  });

  const spinBar = h(
    'div',
    { class: 'wd-spin-bar' },
    spinLeftBtn,
    spinRightBtn,
  );

  // On desktop the header already exposes keyboard-accessible spin buttons, so keep the
  // floating stage buttons decorative; on mobile bottom-sheet the header spin buttons are
  // hidden, so expose the floating stage buttons to keyboard & screen-reader users.
  const sheetQuery = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(BOTTOM_SHEET_MEDIA)
    : null;
  const syncSpinBarA11y = () => {
    const mobileSheet = sheetQuery?.matches ?? false;
    if (mobileSheet) {
      spinBar.removeAttribute('aria-hidden');
      spinLeftBtn.removeAttribute('tabindex');
      spinLeftBtn.removeAttribute('aria-hidden');
      spinRightBtn.removeAttribute('tabindex');
      spinRightBtn.removeAttribute('aria-hidden');
    } else {
      spinBar.setAttribute('aria-hidden', 'true');
      spinLeftBtn.setAttribute('tabindex', '-1');
      spinLeftBtn.setAttribute('aria-hidden', 'true');
      spinRightBtn.setAttribute('tabindex', '-1');
      spinRightBtn.setAttribute('aria-hidden', 'true');
    }
  };
  syncSpinBarA11y();
  sheetQuery?.addEventListener?.('change', syncSpinBarA11y);
  const dispose = () => {
    sheetQuery?.removeEventListener?.('change', syncSpinBarA11y);
  };

  const spinStage = h('div', { class: 'wd-spin-stage', role: 'presentation' }, spinBar);
  let activePointerId: number | null = null;
  let lastX = 0;

  spinStage.addEventListener('selectstart', (e) => e.preventDefault());
  spinStage.addEventListener('pointerdown', (e) => {
    if ((e.target as HTMLElement | null)?.closest('button')) return;
    if (activePointerId !== null) return;
    e.preventDefault();
    activePointerId = e.pointerId;
    lastX = e.clientX;
    spinStage.classList.add('wd-spin-stage--dragging');
    try {
      spinStage.setPointerCapture?.(e.pointerId);
    } catch {
      /* ignore */
    }
  });
  spinStage.addEventListener('pointermove', (e) => {
    if (activePointerId === null || e.pointerId !== activePointerId) return;
    const dx = e.clientX - lastX;
    lastX = e.clientX;
    if (dx !== 0) opts.onSpin(dx * 0.014);
  });
  const endDrag = (e: PointerEvent) => {
    if (activePointerId === null || e.pointerId !== activePointerId) return;
    activePointerId = null;
    spinStage.classList.remove('wd-spin-stage--dragging');
    try {
      if (spinStage.hasPointerCapture?.(e.pointerId)) {
        spinStage.releasePointerCapture?.(e.pointerId);
      }
    } catch {
      /* ignore */
    }
  };
  spinStage.addEventListener('pointerup', endDrag);
  spinStage.addEventListener('pointercancel', endDrag);

  shell.append(spinStage, wrap);

  const apply = (fn: (p: PlayerProfile) => void) => {
    const next = updateProfile((p) => {
      fn(p);
      p.hasCustomized = true;
    });
    playSfx('pop');
    opts.onChange(next);
    render(true);
  };

  const swatchRow = (
    label: string,
    colors: readonly string[],
    selected: number,
    onPick: (idx: number) => void,
    cat: LookCategory,
    keyPrefix: string,
  ) =>
    h('div', { class: 'wd-group', 'data-cat': cat },
      h('p', { class: 'wd-label' }, label),
      h('div', { class: 'wd-swatches' },
        ...colors.map((hex, idx) => h('button', {
          type: 'button',
          class: idx === selected ? 'wd-swatch wd-swatch--active' : 'wd-swatch',
          style: `background:${hex}`,
          'data-focus': `${keyPrefix}-${idx}`,
          'aria-label': `${label} ${idx + 1}`,
          'aria-pressed': String(idx === selected),
          onclick: () => onPick(idx),
        }))));

  const renderLook = (p: PlayerProfile) => h('div', { class: 'wd-body' },
    swatchRow('Piel', SKIN_TONES, p.avatar.skinTone, (i) => apply((x) => { x.avatar.skinTone = i; }), 'piel', 'wd-skin'),
    h('div', { class: 'wd-group', 'data-cat': 'pelo' },
      h('p', { class: 'wd-label' }, 'Peinado'),
      h('div', { class: 'wd-chips' },
        ...HAIR_STYLES.map((style) => Button(HAIR_LABELS[style], {
          variant: p.avatar.hairStyle === style ? 'secondary' : 'ghost',
          className: 'btn--mini',
          pressed: p.avatar.hairStyle === style,
          focusKey: `wd-hair-${style}`,
          onClick: () => apply((x) => { x.avatar.hairStyle = style; }),
        })))),
    swatchRow('Color de pelo', HAIR_COLORS, p.avatar.hairColor, (i) => apply((x) => { x.avatar.hairColor = i; }), 'pelo', 'wd-hair-color'),
    h('div', { class: 'wd-group', 'data-cat': 'ropa' },
      h('p', { class: 'wd-label' }, 'Ropa'),
      h('div', { class: 'wd-chips' },
        ...OUTFIT_STYLES.map((style) => Button(OUTFIT_LABELS[style], {
          variant: p.avatar.outfitStyle === style ? 'secondary' : 'ghost',
          className: 'btn--mini',
          pressed: p.avatar.outfitStyle === style,
          focusKey: `wd-outfit-${style}`,
          onClick: () => apply((x) => { x.avatar.outfitStyle = style; }),
        })))),
    swatchRow('Color de arriba', CLOTHING_COLORS, p.avatar.shirtColor, (i) => apply((x) => { x.avatar.shirtColor = i; }), 'ropa', 'wd-shirt'),
    swatchRow('Color de abajo', CLOTHING_COLORS, p.avatar.pantsColor, (i) => apply((x) => { x.avatar.pantsColor = i; }), 'ropa', 'wd-pants'),
    h('div', { class: 'wd-group', 'data-cat': 'gafas' },
      h('p', { class: 'wd-label' }, 'Gafas'),
      Button(p.avatar.glasses ? '👓 Con gafas' : '😊 Sin gafas', {
        variant: p.avatar.glasses ? 'primary' : 'ghost',
        className: 'btn--mini',
        pressed: p.avatar.glasses,
        focusKey: 'wd-glasses',
        onClick: () => apply((x) => { x.avatar.glasses = !x.avatar.glasses; }),
      })),
    h('div', { class: 'wd-group', 'data-cat': 'loro' },
      h('p', { class: 'wd-label' }, '🦜 Color de Loro'),
      h('div', { class: 'wd-chips' },
        ...PARROT_SCHEMES.map((s, idx) => Button(PARROT_LABELS[idx] ?? s.id, {
          variant: p.avatar.parrotScheme === idx ? 'secondary' : 'ghost',
          className: 'btn--mini',
          pressed: p.avatar.parrotScheme === idx,
          focusKey: `wd-parrot-${idx}`,
          onClick: () => apply((x) => { x.avatar.parrotScheme = idx; }),
        })))),
  );

  const renderGear = (p: PlayerProfile) => {
    const unlocked = new Set<GearId>(p.unlockedGear);
    const slots: GearSlot[] = ['hat', 'back', 'hand', 'accessory'];
    return h('div', { class: 'wd-body' },
      h('p', { class: 'muted wd-count' }, `🎁 Equipo desbloqueado: ${unlocked.size} / ${GEAR_CATALOG.length}`),
      ...slots.map((slot) => h('div', { class: 'wd-group' },
        h('p', { class: 'wd-label' }, GEAR_SLOT_LABELS[slot].es),
        h('div', { class: 'wd-gear-grid' },
          h('button', {
            type: 'button',
            class: p.equipped[slot] === null ? 'wd-gear wd-gear--active' : 'wd-gear',
            'data-focus': `wd-gear-${slot}-none`,
            'aria-pressed': String(p.equipped[slot] === null),
            onclick: () => apply((x) => { x.equipped[slot] = null; }),
          }, '✖️ Nada'),
          ...GEAR_CATALOG.filter((g) => g.slot === slot).map((item) => {
            const isUnlocked = unlocked.has(item.id);
            const isEquipped = p.equipped[slot] === item.id;
            const hint = gearUnlockHint(item);
            return h('button', {
              type: 'button',
              class: isEquipped
                ? 'wd-gear wd-gear--active'
                : isUnlocked
                  ? 'wd-gear'
                  : 'wd-gear wd-gear--locked',
              'data-focus': `wd-gear-${slot}-${item.id}`,
              'aria-pressed': isUnlocked ? String(isEquipped) : undefined,
              title: isUnlocked ? item.name.en : hint.es,
              onclick: () => {
                if (!isUnlocked) {
                  playSfx('oops');
                  speakEnglish(hint.en, { mode: 'click' });
                  return;
                }
                speakEnglish(item.name.en, { mode: 'click' });
                apply((x) => { x.equipped[slot] = item.id; });
              },
            },
            h('span', { class: 'wd-gear__icon' }, isUnlocked ? item.emoji : '🔒'),
            h('span', { class: 'wd-gear__name' }, item.name.es),
            !isUnlocked ? h('span', { class: 'wd-gear__hint' }, hint.es) : null);
          })))));
  };

  const render = (preserveBodyScroll = false) => {
    const prevFocusKey = wrap.contains(document.activeElement)
      ? (document.activeElement as HTMLElement).dataset.focus
      : undefined;
    const prevCatScroll = wrap.querySelector<HTMLElement>('.wd-cat-bar')?.scrollLeft ?? 0;
    const prevBodyScroll = preserveBodyScroll
      ? (wrap.querySelector<HTMLElement>('.wd-body')?.scrollTop ?? 0)
      : 0;

    const p = loadProfile();
    const activeCat: MobileCategory = tab === 'gear' ? 'equipo' : mobileCat;
    wrap.dataset.mobileCat = activeCat;
    const catBar = h('div', { class: 'wd-cat-bar', role: 'group', 'aria-label': 'Categorías' },
      ...MOBILE_CATS.map((cat) => Button(cat.label, {
        variant: activeCat === cat.id ? 'primary' : 'ghost',
        className: 'btn--mini wd-cat-chip',
        pressed: activeCat === cat.id,
        focusKey: `wd-cat-${cat.id}`,
        onClick: () => {
          playSfx('pop');
          mobileCat = cat.id;
          if (cat.id === 'equipo') {
            tab = 'gear';
          } else {
            lastLookCat = cat.id;
            tab = 'look';
          }
          render(false);
        },
      })));
    const bodyEl = tab === 'look' ? renderLook(p) : renderGear(p);

    wrap.replaceChildren(
      h('div', { class: 'wd-handle', 'aria-hidden': 'true' }),
      h('div', { class: 'wd-head' },
        h('h2', {}, '🪞 Mi personaje'),
        h('div', { class: 'wd-head-btns' },
          makeSpinButton({ dir: 'left', className: 'btn btn--ghost btn--mini wd-head-spin', focusKey: 'wd-spin-l', ariaLabel: 'Girar izquierda', onClick: () => { playSfx('pop'); opts.onSpin(-0.65); } }),
          makeSpinButton({ dir: 'right', className: 'btn btn--ghost btn--mini wd-head-spin', focusKey: 'wd-spin-r', ariaLabel: 'Girar derecha', onClick: () => { playSfx('pop'); opts.onSpin(0.65); } }),
          Button('✖', { variant: 'ghost', className: 'btn--mini', focusKey: 'wd-close', ariaLabel: 'Cerrar vestidor', onClick: () => opts.onClose() }))),
      h('div', { class: 'wd-tabs' },
        Button('🎨 Aspecto', {
          variant: tab === 'look' ? 'primary' : 'ghost',
          className: 'btn--mini',
          pressed: tab === 'look',
          focusKey: 'wd-tab-look',
          onClick: () => {
            tab = 'look';
            mobileCat = lastLookCat;
            render(false);
          },
        }),
        Button('🎒 Equipo', {
          variant: tab === 'gear' ? 'primary' : 'ghost',
          className: 'btn--mini',
          pressed: tab === 'gear',
          focusKey: 'wd-tab-gear',
          onClick: () => {
            tab = 'gear';
            mobileCat = 'equipo';
            render(false);
          },
        })),
      catBar,
      bodyEl,
      h('div', { class: 'wd-foot' },
        Button('✅ ¡Listo!', {
          variant: 'primary',
          large: true,
          focusKey: 'wd-done',
          onClick: () => {
            playSfx('surprise');
            opts.onClose();
          },
        })),
    );

    catBar.scrollLeft = prevCatScroll;
    const activeChip = catBar.querySelector<HTMLElement>(`[data-focus="wd-cat-${activeCat}"]`);
    activeChip?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    if (preserveBodyScroll) bodyEl.scrollTop = prevBodyScroll;
    if (prevFocusKey) {
      wrap.querySelector<HTMLElement>(`[data-focus="${prevFocusKey}"]`)?.focus();
    }
  };

  render(false);
  return Object.assign(shell, { dispose });
}
