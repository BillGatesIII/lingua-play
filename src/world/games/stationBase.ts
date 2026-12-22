import type * as THREE from 'three';
import type { GearItem } from '../../shared/gear';
import { completeGameRound } from '../../shared/playBreak';
import { syncGearUnlocks } from '../../shared/profile';
import type { RewardShelf } from '../../shared/rewards';
import { playSfx } from '../../shared/sfx';
import { loadProgress, updateProgress, type Progress } from '../../shared/storage';
import { Button } from '../../ui/components';
import { h, type Child } from '../../ui/dom';
import { CharacterBubble, EndCard, StatusBanner, StepDots } from '../../ui/gameShell';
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
  update(dt: number, elapsed: number): void;
  onPointerMove?(raycaster: THREE.Raycaster): string | null;
  onPointerClick?(raycaster: THREE.Raycaster): boolean;
  onPointerDrag?(raycaster: THREE.Raycaster, phase: 'start' | 'move' | 'end'): boolean;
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
  const top = h('div', { class: 'st-hud__top' },
    h('div', { class: 'st-hud__id' },
      h('span', { class: 'st-hud__title' }, opts.title),
      StepDots(opts.index, opts.total, `${opts.noun} ${Math.min(opts.index + 1, opts.total)}/${opts.total}`)),
    Button('← Isla', {
      variant: 'ghost',
      className: 'st-hud__exit',
      ariaLabel: 'Volver a la isla',
      onClick: () => {
        playSfx('step');
        opts.onExit();
      },
    }));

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
}
