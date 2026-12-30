import type * as THREE from 'three';
import { GEAR_CATALOG, progressCountForSource, type GearItem } from '../../shared/gear';
import { completeGameRound } from '../../shared/playBreak';
import { loadProfile, syncGearUnlocks } from '../../shared/profile';
import type { RewardShelf } from '../../shared/rewards';
import { playSfx } from '../../shared/sfx';
import { loadProgress, updateProgress, type Progress } from '../../shared/storage';
import { Button } from '../../ui/components';
import { h, type Child } from '../../ui/dom';
import { CharacterBubble, EndCard, StatusBanner } from '../../ui/gameShell';
import { disposeObjectTree } from '../engine/toonMaterials';

/** Removes all children from `group` and disposes their non-shared GPU resources. */
export function clearGroup(group: THREE.Object3D): void {
  while (group.children.length > 0) {
    const child = group.children[0];
    group.remove(child);
    disposeObjectTree(child);
  }
}

/** Walks up `obj.parent` looking for `userData[key]`. */
export function pickUserData<T = unknown>(obj: THREE.Object3D | null | undefined, key: string): T | undefined {
  let cur: THREE.Object3D | null | undefined = obj;
  while (cur) {
    if (cur.userData[key] !== undefined) return cur.userData[key] as T;
    cur = cur.parent;
  }
  return undefined;
}

/** Marks a reusable geometry or material so `disposeObjectTree` skips disposing it. */
export function markShared<T extends THREE.BufferGeometry | THREE.Material>(resource: T): T {
  resource.userData.shared = true;
  return resource;
}

/** Full 32-bit seed matching the 2D games' RNG seeding pattern. */
export function makeStationSeed(salt: number): number {
  return (Date.now() ^ salt) >>> 0;
}

export interface StationContext {
  hudRoot: HTMLElement;
  exitStation(): void;
  onProgressUpdated(progress: Progress, newGear: GearItem[]): void;
  onTrainPark?(): void;
  onTrainDispatch?(): void;
  onTrainResume?(): void;
  onBreakStart?(): void;
}

export interface WorldGameStation {
  readonly id: RewardShelf;
  readonly title: string;
  readonly emoji: string;
  readonly position: THREE.Vector3;
  readonly interactRadius: number;
  readonly cameraPos: THREE.Vector3;
  readonly cameraLookAt: THREE.Vector3;
  readonly group: THREE.Group;

  enter(ctx: StationContext): void;
  exit(): void;
  update(dt: number, elapsed: number, reducedMotion?: boolean): void;
  getPointerCursor?(raycaster: THREE.Raycaster): string | null;
  onPointerMove?(raycaster: THREE.Raycaster): string | null;
  onPointerClick?(raycaster: THREE.Raycaster): boolean;
  onPointerDrag?(raycaster: THREE.Raycaster, phase: 'start' | 'move' | 'end' | 'cancel'): boolean;
  onKeyDown?(e: KeyboardEvent): boolean;
}

export function awardStationReward(
  ctx: StationContext,
  mutate: (p: Progress) => void,
): GearItem[] {
  const updated = updateProgress(mutate);
  const newGear = syncGearUnlocks(updated);
  ctx.onProgressUpdated(updated, newGear);
  return newGear;
}

export function finishStationRound(ctx: StationContext): void {
  completeGameRound();
  const updated = loadProgress();
  const newGear = syncGearUnlocks(updated);
  if (newGear.length > 0) {
    ctx.onProgressUpdated(updated, newGear);
  }
}

export interface StationHudFrameOptions {
  title: string;
  noun: string;
  index: number;
  total: number;
  stationId?: RewardShelf;
  earned?: readonly string[];
  bubble?: {
    emoji: string;
    name: string;
    englishName?: string;
    text?: string;
    englishText?: string;
    extra?: Child;
  };
  message?: string | null;
  actions?: Child[];
  endCard?: {
    title: string;
    art: Child;
    body: string;
    againLabel: string;
    againVoice: string;
    onAgain: () => void;
    onBreakChange: () => void;
  };
  onExit: () => void;
}

/** Floating translucent sticker HUD that sits over the live 3D game scene without obscuring it. */
export function renderStationHud(root: HTMLElement, opts: StationHudFrameOptions): void {
  const milestones = opts.stationId
    ? GEAR_CATALOG.filter((g) => g.source === opts.stationId)
    : [];
  const unlockedGear = milestones.length > 0 ? new Set(loadProfile().unlockedGear) : null;
  const lifetimeCount = milestones.length > 0 && opts.stationId
    ? progressCountForSource(loadProgress(), 0, opts.stationId)
    : 0;

  const track = h(
    'div',
    {
      class: milestones.length > 0 ? 'st-track st-track--with-gear' : 'st-track',
      role: 'group',
      'aria-label': `${opts.noun} ${Math.min(opts.index + 1, opts.total)}/${opts.total}`,
    },
    ...Array.from({ length: opts.total }, (_, i) => {
      const done = i < opts.index;
      const active = i === opts.index;
      const slotClass = done
        ? 'st-track__slot st-track__slot--done'
        : active
          ? 'st-track__slot st-track__slot--active'
          : 'st-track__slot st-track__slot--future';
      const milestone = milestones.find((g) => g.requiredCount === i + 1);
      const isUnlocked = milestone
        ? (Boolean(unlockedGear?.has(milestone.id)) || lifetimeCount >= milestone.requiredCount)
        : false;
      const milestoneStatus = milestone
        ? (isUnlocked
          ? 'desbloqueado'
          : `${milestone.requiredCount} ${milestone.requiredCount === 1 ? 'estrella' : 'estrellas'}`)
        : '';

      return h(
        'div',
        { class: 'st-track__cell' },
        h(
          'span',
          {
            class: slotClass,
            'aria-current': active ? 'step' : undefined,
          },
          done ? (opts.earned?.[i] ?? '⭐') : String(i + 1),
          milestone
            ? h(
                'span',
                {
                  class: isUnlocked
                    ? 'st-track__gear st-track__gear--unlocked'
                    : 'st-track__gear st-track__gear--locked',
                  role: 'img',
                  title: milestone.name.es,
                  'aria-label': `${milestone.name.es} (${milestoneStatus})`,
                },
                h('span', { class: 'st-track__gear-emoji', 'aria-hidden': 'true' }, milestone.emoji),
                !isUnlocked
                  ? h('span', { class: 'st-track__gear-gift', 'aria-hidden': 'true' }, '🎁')
                  : null,
              )
            : null,
        ),
      );
    }),
  );

  const top = h(
    'div',
    { class: 'st-hud__top' },
    h(
      'div',
      { class: 'st-hud__bar' },
      Button('← 🏝️ Isla', {
        variant: 'ghost',
        className: 'st-hud__exit',
        ariaLabel: 'Volver a la isla',
        onClick: () => {
          playSfx('step');
          opts.onExit();
        },
      }),
      h(
        'div',
        { class: 'st-hud__id' },
        h('span', { class: 'st-hud__title' }, opts.title),
        track,
      ),
    ),
  );

  if (opts.endCard) {
    const ec = EndCard({
      title: opts.endCard.title,
      art: opts.endCard.art,
      body: opts.endCard.body,
      againLabel: opts.endCard.againLabel,
      againVoice: opts.endCard.againVoice,
      againFocusKey: 'st-again',
      onAgain: opts.endCard.onAgain,
      onBreakChange: opts.endCard.onBreakChange,
    });
    // Replace the classic home link button with an island return button
    const links = ec.querySelectorAll<HTMLAnchorElement>('a[href="#/"]');
    links.forEach((a) => {
      a.addEventListener('click', (e) => {
        e.preventDefault();
        opts.onExit();
      });
    });
    root.replaceChildren(h('div', { class: 'st-hud' }, top, h('div', { class: 'st-hud__center' }, ec)));
    return;
  }

  const prevFocusKey = root.contains(document.activeElement)
    ? (document.activeElement as HTMLElement).dataset.focus
    : undefined;

  const bubble = opts.bubble ? CharacterBubble(opts.bubble) : null;
  const bottom = h('div', { class: 'st-hud__bottom' },
    StatusBanner(opts.message ?? null),
    opts.actions && opts.actions.length > 0
      ? h('div', { class: 'st-hud__actions' }, ...opts.actions)
      : null);

  root.replaceChildren(
    h('div', { class: 'st-hud' },
      top,
      bubble ? h('div', { class: 'st-hud__bubble' }, bubble) : null,
      bottom),
  );

  if (prevFocusKey) {
    const target = root.querySelector<HTMLElement>(`[data-focus="${CSS.escape ? CSS.escape(prevFocusKey) : prevFocusKey}"]`);
    if (target && !('disabled' in target && Boolean((target as HTMLButtonElement).disabled))) {
      target.focus();
    }
  }
}
