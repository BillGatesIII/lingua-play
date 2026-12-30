import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DynamicQuest } from '../quests/questTypes';
import { createAvatarDrawer } from './avatarModal';
import { createMapModal, MAP_DESTINATIONS } from './mapModal';
import { WorldHud } from './worldHud';

function makeCallbacks() {
  return {
    onOpenMap: vi.fn(),
    onOpenAvatar: vi.fn(),
    onOpenAlbum: vi.fn(),
    onCycleMood: vi.fn(),
    onGuideQuest: vi.fn(),
    onJump: vi.fn(),
    onWhistle: vi.fn(),
    onInteractPrompt: vi.fn(),
  };
}

describe('WorldHud', () => {
  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = '';
  });

  it('renders quest icons for all 6 quest kinds, sets aria-label, and pulses once per new quest id', () => {
    const hud = new WorldHud(makeCallbacks(), 'morning');
    document.body.append(hud.root);

    const dock = hud.root.querySelector<HTMLElement>('.wh-quest-dock')!;
    const pill = hud.root.querySelector<HTMLButtonElement>('.wh-quest-pill')!;
    const icon = hud.root.querySelector<HTMLElement>('.wh-quest-pill__icon')!;
    const title = hud.root.querySelector<HTMLElement>('.wh-quest-pill__title')!;

    expect(dock.hidden).toBe(true);

    const cases: { quest: DynamicQuest; expectedIcon: string }[] = [
      {
        quest: {
          kind: 'delivery',
          id: 'q-del',
          title: { es: 'Entrega para Mateo', en: 'Delivery for Mateo' },
          prompt: { es: 'Lleva manzanas', en: 'Bring apples' },
          productEmoji: '🍎',
          productName: { es: 'manzanas', en: 'apples' },
          qty: 2,
          pickupSpot: { x: 0, z: 0 },
          recipientVillagerId: 'v1',
          recipientName: 'Mateo',
        },
        expectedIcon: '🍎',
      },
      {
        quest: {
          kind: 'delivery',
          id: 'q-del-fallback',
          title: { es: 'Entrega', en: 'Delivery' },
          prompt: { es: 'Lleva paquete', en: 'Bring box' },
          productEmoji: '',
          productName: { es: 'caja', en: 'box' },
          qty: 1,
          pickupSpot: { x: 0, z: 0 },
          recipientVillagerId: 'v1',
          recipientName: 'Mateo',
        },
        expectedIcon: '📦',
      },
      {
        quest: {
          kind: 'treasure-hunt',
          id: 'q-tr',
          title: { es: 'Tesoro', en: 'Treasure' },
          prompt: { es: 'Busca el tesoro', en: 'Find treasure' },
          landmarkName: { es: 'Plaza', en: 'Plaza' },
          targetSpot: { x: 1, z: 1 },
          rewardEmoji: '👑',
        },
        expectedIcon: '👑',
      },
      {
        quest: {
          kind: 'treasure-hunt',
          id: 'q-tr-fallback',
          title: { es: 'Tesoro oculto', en: 'Hidden treasure' },
          prompt: { es: 'Busca la gema', en: 'Find gem' },
          landmarkName: { es: 'Plaza', en: 'Plaza' },
          targetSpot: { x: 1, z: 1 },
          rewardEmoji: '',
        },
        expectedIcon: '💎',
      },
      {
        quest: {
          kind: 'wild-chameleon',
          id: 'q-cham',
          title: { es: 'Camaleón', en: 'Chameleon' },
          prompt: { es: 'Pinta el camaleón', en: 'Paint chameleon' },
          spot: { x: 1, z: 1 },
          targetColor: 'green',
          availablePots: ['blue', 'yellow'],
        },
        expectedIcon: '🦎',
      },
      {
        quest: {
          kind: 'village-mystery',
          id: 'q-mys',
          title: { es: 'Misterio', en: 'Mystery' },
          prompt: { es: 'Encuentra al vecino', en: 'Find villager' },
          targetVillagerId: 'v2',
          targetName: 'Sofía',
        },
        expectedIcon: '🔎',
      },
      {
        quest: {
          kind: 'stepping-stones',
          id: 'q-step',
          title: { es: 'Piedras', en: 'Stones' },
          prompt: { es: 'Completa la serie', en: 'Finish sequence' },
          spot: { x: 0, z: 0 },
          sequence: [2, 4, null, 8],
          answer: 6,
          choices: [5, 6, 7],
        },
        expectedIcon: '🔢',
      },
      {
        quest: {
          kind: 'runaway-sign',
          id: 'q-sign',
          title: { es: 'Cartel', en: 'Sign' },
          prompt: { es: 'Ordena las letras', en: 'Order letters' },
          spot: { x: 0, z: 0 },
          wordEmoji: '',
          wordAnswer: 'SOL',
          wordEnglish: 'sun',
          scrambledLetters: ['L', 'O', 'S'],
        },
        expectedIcon: '🪧',
      },
    ];

    for (const { quest, expectedIcon } of cases) {
      hud.setQuest(quest);
      expect(dock.hidden).toBe(false);
      expect(icon.textContent).toBe(expectedIcon);
      expect(title.textContent).toBe(quest.title.es);
      expect(pill.getAttribute('aria-label')).toBe(`Misión activa: ${quest.title.es}. ${quest.prompt.es}`);
      expect(pill.classList.contains('wh-quest-pill--new')).toBe(true);
    }

    // Calling setQuest with the same id does not re-add the pulse class after removal
    pill.classList.remove('wh-quest-pill--new');
    hud.setQuest(cases[cases.length - 1].quest);
    expect(pill.classList.contains('wh-quest-pill--new')).toBe(false);

    // Clearing hides the dock and resets lastQuestId so the same quest pulses if set again
    hud.setQuest(null);
    expect(dock.hidden).toBe(true);
    hud.setQuest(cases[cases.length - 1].quest);
    expect(pill.classList.contains('wh-quest-pill--new')).toBe(true);

    hud.dispose();
  });

  it('toggles world-hud--interact class when interact prompt is shown and cleared', () => {
    const hud = new WorldHud(makeCallbacks(), 'morning');
    expect(hud.root.classList.contains('world-hud--interact')).toBe(false);

    hud.setInteractPrompt('Hablar con Mateo');
    expect(hud.root.classList.contains('world-hud--interact')).toBe(true);

    hud.setInteractPrompt(null);
    expect(hud.root.classList.contains('world-hud--interact')).toBe(false);

    hud.dispose();
  });
});

describe('createAvatarDrawer', () => {
  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = '';
  });

  it('switches mobile categories with valid aria-pressed group semantics and remembers last look category', () => {
    const shell = createAvatarDrawer({
      onChange: vi.fn(),
      onSpin: vi.fn(),
      onClose: vi.fn(),
    });
    document.body.append(shell);

    const drawer = shell.querySelector<HTMLElement>('.world-drawer')!;
    const catBar = drawer.querySelector<HTMLElement>('.wd-cat-bar')!;
    expect(catBar.getAttribute('role')).toBe('group');
    expect(drawer.dataset.mobileCat).toBe('piel');

    // Switch to Pelo
    const peloBtn = drawer.querySelector<HTMLButtonElement>('[data-focus="wd-cat-pelo"]')!;
    peloBtn.focus();
    peloBtn.click();
    expect(drawer.dataset.mobileCat).toBe('pelo');
    expect(drawer.querySelector('[data-focus="wd-cat-pelo"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(drawer.querySelector('[data-focus="wd-cat-piel"]')?.getAttribute('aria-pressed')).toBe('false');
    // Focus preserved across render()
    expect(document.activeElement?.getAttribute('data-focus')).toBe('wd-cat-pelo');

    // Swatch click (apply -> render(true)) preserves focus on the clicked swatch
    const hairColorSwatch = drawer.querySelector<HTMLButtonElement>('[data-focus="wd-hair-color-2"]')!;
    hairColorSwatch.focus();
    hairColorSwatch.click();
    expect(document.activeElement?.getAttribute('data-focus')).toBe('wd-hair-color-2');
    expect(drawer.querySelector('[data-focus="wd-hair-color-2"]')?.getAttribute('aria-pressed')).toBe('true');

    // Switch to Equipo via desktop tab syncs mobileCat to 'equipo'
    drawer.querySelector<HTMLButtonElement>('[data-focus="wd-tab-gear"]')!.click();
    expect(drawer.dataset.mobileCat).toBe('equipo');
    expect(drawer.querySelector('.wd-gear-grid')).not.toBeNull();

    // Switch back to Aspecto tab: restores last look category ('pelo')
    drawer.querySelector<HTMLButtonElement>('[data-focus="wd-tab-look"]')!.click();
    expect(drawer.dataset.mobileCat).toBe('pelo');

    // Switch to Equipo via mobile chip preserves focus
    const equipoBtn = drawer.querySelector<HTMLButtonElement>('[data-focus="wd-cat-equipo"]')!;
    equipoBtn.focus();
    equipoBtn.click();
    expect(drawer.dataset.mobileCat).toBe('equipo');
    expect(document.activeElement?.getAttribute('data-focus')).toBe('wd-cat-equipo');

    shell.dispose();
  });

  it('syncs spin-stage button a11y with desktop/mobile media query changes and cleans up on dispose', () => {
    const origMatchMedia = window.matchMedia;
    try {
      let matches = false;
      const listeners = new Set<() => void>();
      const addEventListener = vi.fn((_ev: string, fn: () => void) => listeners.add(fn));
      const removeEventListener = vi.fn((_ev: string, fn: () => void) => listeners.delete(fn));
      window.matchMedia = vi.fn().mockImplementation(() => ({
        get matches() { return matches; },
        addEventListener,
        removeEventListener,
      })) as unknown as typeof window.matchMedia;

      const shell = createAvatarDrawer({
        onChange: vi.fn(),
        onSpin: vi.fn(),
        onClose: vi.fn(),
      });
      const spinBar = shell.querySelector<HTMLElement>('.wd-spin-bar')!;
      const spinBtns = shell.querySelectorAll<HTMLButtonElement>('.wd-spin-btn');

      // Desktop (matches: false): spin-stage buttons are decorative/hidden from SR & Tab
      expect(spinBar.getAttribute('aria-hidden')).toBe('true');
      for (const btn of spinBtns) {
        expect(btn.getAttribute('tabindex')).toBe('-1');
        expect(btn.getAttribute('aria-hidden')).toBe('true');
      }

      // Transition to mobile bottom-sheet (matches: true): spin-stage buttons become accessible
      matches = true;
      for (const fn of listeners) fn();
      expect(spinBar.hasAttribute('aria-hidden')).toBe(false);
      expect(spinBtns.length).toBe(2);
      for (const btn of spinBtns) {
        expect(btn.hasAttribute('tabindex')).toBe(false);
        expect(btn.hasAttribute('aria-hidden')).toBe(false);
      }

      // dispose() immediately removes the MediaQueryList listener
      shell.dispose();
      expect(removeEventListener).toHaveBeenCalledTimes(1);
      expect(listeners.size).toBe(0);
    } finally {
      window.matchMedia = origMatchMedia;
    }
  });

  it('renders wardrobe spin buttons with non-selectable SVG icons and rotates on repeated clicks', () => {
    const onSpin = vi.fn();
    const shell = createAvatarDrawer({
      onChange: vi.fn(),
      onSpin,
      onClose: vi.fn(),
    });
    expect(shell.getAttribute('role')).toBe('dialog');
    expect(shell.getAttribute('aria-modal')).toBe('true');

    const spinBtns = shell.querySelectorAll<HTMLButtonElement>('.wd-spin-btn');
    const headSpinBtns = shell.querySelectorAll<HTMLButtonElement>('.wd-head-spin');
    expect(spinBtns.length).toBe(2);
    expect(headSpinBtns.length).toBe(2);
    for (const btn of [...spinBtns, ...headSpinBtns]) {
      expect(btn.querySelector('svg.wd-spin-icon')).not.toBeNull();
      expect(btn.textContent).toBe('');
      expect(btn.getAttribute('draggable')).toBe('false');
      const selEv = new Event('selectstart', { cancelable: true });
      btn.dispatchEvent(selEv);
      expect(selEv.defaultPrevented).toBe(true);
      const dragEv = new Event('dragstart', { cancelable: true });
      btn.dispatchEvent(dragEv);
      expect(dragEv.defaultPrevented).toBe(true);
    }
    spinBtns[0].click();
    spinBtns[0].click();
    spinBtns[1].click();
    headSpinBtns[0].click();
    headSpinBtns[1].click();
    expect(onSpin).toHaveBeenNthCalledWith(1, -0.65);
    expect(onSpin).toHaveBeenNthCalledWith(2, -0.65);
    expect(onSpin).toHaveBeenNthCalledWith(3, 0.65);
    expect(onSpin).toHaveBeenNthCalledWith(4, -0.65);
    expect(onSpin).toHaveBeenNthCalledWith(5, 0.65);
    shell.dispose();
  });
});

describe('createMapModal', () => {
  it('makes both map pins and list items walk directly without Ir/Viajar buttons', () => {
    const onWalkTo = vi.fn();
    const onClose = vi.fn();
    const modal = createMapModal({
      playerX: 0,
      playerZ: 6,
      activeQuest: null,
      onWalkTo,
      onClose,
    });
    document.body.append(modal);

    expect(modal.textContent).not.toContain('Viajar');
    expect(modal.querySelector('.wm-row__btns')).toBeNull();
    expect(modal.querySelector('.wm-hint')?.textContent).toContain('caminar');
    expect(modal.querySelector('.wm-player')?.getAttribute('aria-label')).toBe('Tú estás aquí');

    const rows = modal.querySelectorAll<HTMLButtonElement>('button.wm-row');
    expect(rows.length).toBe(MAP_DESTINATIONS.length);
    const pins = modal.querySelectorAll<HTMLButtonElement>('button.wm-pin');
    expect(pins.length).toBe(MAP_DESTINATIONS.length);
    for (const btn of [...rows, ...pins]) {
      expect(btn.getAttribute('aria-label')).toMatch(/^Caminar hasta /);
    }

    const pinNames = Array.from(modal.querySelectorAll('.wm-pin__name')).map((el) => el.textContent);
    expect(new Set(pinNames).size).toBe(MAP_DESTINATIONS.length);

    rows[2].click();
    pins[4].click();
    expect(onWalkTo).toHaveBeenNthCalledWith(1, MAP_DESTINATIONS[2].id);
    expect(onWalkTo).toHaveBeenNthCalledWith(2, MAP_DESTINATIONS[4].id);
  });
});
