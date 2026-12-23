import type { GearItem } from '../../shared/gear';
import { MOOD_LABELS } from '../engine/moods';
import type { IslandMood } from '../../shared/profile';
import { playSfx } from '../../shared/sfx';
import { Button } from '../../ui/components';
import { h } from '../../ui/dom';
import type { DynamicQuest } from '../quests/questTypes';

export interface WorldHudCallbacks {
  onOpenMap(): void;
  onOpenAvatar(): void;
  onOpenAlbum(): void;
  onCycleMood(): void;
  onGuideQuest(): void;
  onJump(): void;
  onWhistle(): void;
  onInteractPrompt(): void;
}

export class WorldHud {
  readonly root = h('div', { class: 'world-hud' });
  readonly hoverTip = h('div', { class: 'world-hover-tip', hidden: true });
  private readonly questDock: HTMLElement;
  private readonly questPill = h('button', { type: 'button', class: 'wh-quest-pill' });
  private readonly moodBtn: HTMLButtonElement;
  private readonly interactBtn = h('button', { type: 'button', class: 'wh-interact-btn', hidden: true });
  private readonly interactLive = h('span', { class: 'sr-only', role: 'status', 'aria-live': 'polite' });
  private readonly whistleBtn: HTMLButtonElement;
  private readonly toast = h('div', { class: 'wh-toast', role: 'status', 'aria-live': 'polite', hidden: true });
  private lastInteractLabel: string | null = null;
  private toastTimer: number | null = null;

  constructor(callbacks: WorldHudCallbacks, initialMood: IslandMood) {
    this.questPill.addEventListener('click', () => {
      playSfx('pop');
      callbacks.onGuideQuest();
    });
    this.interactBtn.addEventListener('click', () => {
      playSfx('pop');
      callbacks.onInteractPrompt();
    });

    const m = MOOD_LABELS[initialMood];
    this.moodBtn = Button(`${m.icon} ${m.es}`, {
      variant: 'ghost',
      className: 'wh-pill',
      ariaLabel: 'Cambiar ambiente de la isla',
      onClick: () => {
        playSfx('pop');
        callbacks.onCycleMood();
      },
    }) as HTMLButtonElement;

    this.whistleBtn = Button('🚂 Silbar', {
      variant: 'secondary',
      className: 'wh-pill',
      onClick: () => callbacks.onWhistle(),
    }) as HTMLButtonElement;
    this.whistleBtn.hidden = true;

    const topLeft = h('div', { class: 'wh-cluster wh-cluster--tl' },
      Button('🗺️ Mapa', {
        variant: 'ghost',
        className: 'wh-pill',
        onClick: () => { playSfx('pop'); callbacks.onOpenMap(); },
      }));

    this.questDock = h('div', { class: 'wh-quest-dock', hidden: true }, this.questPill);

    const topRight = h('div', { class: 'wh-cluster wh-cluster--tr' },
      this.moodBtn,
      Button('🪞 Personaje', {
        variant: 'ghost',
        className: 'wh-pill',
        onClick: () => { playSfx('pop'); callbacks.onOpenAvatar(); },
      }),
      Button('🏆 Álbum', {
        variant: 'ghost',
        className: 'wh-pill',
        onClick: () => { playSfx('pop'); callbacks.onOpenAlbum(); },
      }),
      Button('🃏 Vista 2D', {
        variant: 'ghost',
        className: 'wh-pill',
        href: '#/classic',
        onClick: () => playSfx('step'),
      }));

    const bottomBar = h('div', { class: 'wh-bottom' },
      this.interactBtn,
      h('div', { class: 'wh-bottom__quick' },
        this.whistleBtn,
        Button('⬆️ Saltar', {
          variant: 'ghost',
          className: 'wh-pill',
          onClick: () => callbacks.onJump(),
        })));

    this.root.append(topLeft, this.questDock, topRight, this.toast, this.interactLive, bottomBar, this.hoverTip);
  }

  setMood(mood: IslandMood): void {
    const m = MOOD_LABELS[mood];
    this.moodBtn.textContent = `${m.icon} ${m.es}`;
  }

  setWhistleVisible(visible: boolean): void {
    this.whistleBtn.hidden = !visible;
  }

  setQuest(quest: DynamicQuest | null): void {
    if (!quest) {
      this.questDock.hidden = true;
      this.questPill.hidden = true;
      return;
    }
    this.questDock.hidden = false;
    this.questPill.hidden = false;
    this.questPill.textContent = `⭐ Misión: ${quest.title.es} · 🦜`;
    this.questPill.title = quest.prompt.es;
  }

  setInteractPrompt(label: string | null): void {
    if (label === this.lastInteractLabel) return;
    this.lastInteractLabel = label;
    if (!label) {
      this.interactBtn.hidden = true;
      this.interactLive.textContent = '';
      return;
    }
    this.interactBtn.hidden = false;
    this.interactBtn.textContent = `▶ ${label}`;
    this.interactLive.textContent = label;
  }

  setHoverTip(label: string | null, x: number, y: number): void {
    if (!label) {
      this.hoverTip.hidden = true;
      return;
    }
    this.hoverTip.hidden = false;
    this.hoverTip.textContent = label;
    this.hoverTip.style.left = `${Math.round(x + 14)}px`;
    this.hoverTip.style.top = `${Math.round(y - 18)}px`;
  }

  showToast(text: string): void {
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toast.textContent = text;
    this.toast.hidden = false;
    this.toastTimer = window.setTimeout(() => {
      this.toast.hidden = true;
      this.toastTimer = null;
    }, 3600);
  }

  showGearUnlocked(items: readonly GearItem[]): void {
    if (items.length === 0) return;
    const names = items.map((g) => `${g.emoji} ${g.name.es}`).join(', ');
    this.showToast(`🎁 ¡Nuevo equipo! ${names}`);
  }

  dispose(): void {
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
  }
}
