import { ISLAND_RADIUS, LANDMARK_PADS, type LandmarkId } from '../engine/terrain';
import { Button } from '../../ui/components';
import { h } from '../../ui/dom';
import type { DynamicQuest } from '../quests/questTypes';

export interface MapDestination {
  id: LandmarkId;
  emoji: string;
  label: string;
  sub: string;
}

export const MAP_DESTINATIONS: readonly MapDestination[] = [
  { id: 'plaza', emoji: '🦜', label: 'Plaza del Loro', sub: 'Centro de la isla' },
  { id: 'treehouse', emoji: '🏡', label: 'Mi Refugio', sub: 'Vestidor y trofeos' },
  { id: 'market', emoji: '🛒', label: 'Mercado del Sol', sub: 'Palabras y cambio' },
  { id: 'compass', emoji: '🧭', label: 'Bahía de la Brújula', sub: 'Rumbos y mapas' },
  { id: 'colors', emoji: '🎨', label: 'Atelier Camaleón', sub: 'Mezclas de color' },
  { id: 'recipe', emoji: '🍳', label: 'Cocina del Bosque', sub: 'Recetas y fracciones' },
  { id: 'station', emoji: '🚂', label: 'Estación Central', sub: 'La hora y viajes' },
  { id: 'detective', emoji: '🔎', label: 'Plaza de Pistas', sub: 'Lógica y misterios' },
  { id: 'words', emoji: '🔤', label: 'Torre del Búho', sub: 'Letras y palabras' },
  { id: 'garden', emoji: '🌷', label: 'Jardín de Maya', sub: 'Patrones y series' },
  { id: 'melody', emoji: '🐚', label: 'Arrecife Musical', sub: 'Música y espejo' },
  { id: 'balance', emoji: '⚖️', label: 'Taller de Balanzas', sub: 'Álgebra y pesos' },
  { id: 'stars', emoji: '🔭', label: 'Observatorio Estelar', sub: 'Geometría y simetría' },
  { id: 'mosaic', emoji: '🧩', label: 'Patio de Mosaicos', sub: 'Formas y cerámica' },
];

export interface MapModalOptions {
  playerX: number;
  playerZ: number;
  activeQuest: DynamicQuest | null;
  onWalkTo(id: LandmarkId): void;
  onClose(): void;
}

export function createMapModal(opts: MapModalOptions): HTMLElement {
  const toPct = (coord: number) => 50 + (coord / (ISLAND_RADIUS * 0.85)) * 43;

  const PIN_OFFSETS: Partial<Record<LandmarkId, [number, number]>> = {
    plaza: [2, 3],
    treehouse: [-5, -3],
    station: [2, -5],
    detective: [-6, -4],
    recipe: [-3, -4],
    market: [-2, 1],
    colors: [-1, -2],
    words: [2, -1],
    garden: [-2, 4],
    compass: [0, 5],
    melody: [-2, 8],
    balance: [5, -6],
    stars: [-5, 1],
    mosaic: [5, 5],
  };

  const PIN_SHORT_NAMES: Partial<Record<LandmarkId, string>> = {
    plaza: 'Loro',
    treehouse: 'Refugio',
    detective: 'Pistas',
    words: 'Búho',
    garden: 'Jardín',
    balance: 'Balanzas',
    stars: 'Estrellas',
    mosaic: 'Mosaicos',
  };

  const pins = MAP_DESTINATIONS.map((d) => {
    const pad = LANDMARK_PADS[d.id];
    const [ox, oz] = PIN_OFFSETS[d.id] ?? [0, 0];
    const left = toPct(pad.x + ox);
    const top = toPct(pad.z + oz);
    return h('button', {
      type: 'button',
      class: 'wm-pin',
      style: `left:${left}%;top:${top}%`,
      title: `${d.label} — ${d.sub}`,
      'aria-label': `Caminar hasta ${d.label} — ${d.sub}`,
      onclick: () => opts.onWalkTo(d.id),
    },
    h('span', { class: 'wm-pin__emoji', 'aria-hidden': 'true' }, d.emoji),
    h('span', { class: 'wm-pin__name' }, PIN_SHORT_NAMES[d.id] ?? d.label.split(' ')[0]));
  });

  const playerDot = h('div', {
    class: 'wm-player',
    role: 'img',
    'aria-label': 'Tú estás aquí',
    style: `left:${toPct(opts.playerX)}%;top:${toPct(opts.playerZ)}%`,
    title: 'Tú estás aquí',
  }, '📍');

  const card = h('div', { class: 'wm-card', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Mapa de Isla Lingua' },
    h('div', { class: 'wm-head' },
      h('h2', {}, '🗺️ Mapa de Isla Lingua'),
      Button('✖', { variant: 'ghost', className: 'btn--mini', ariaLabel: 'Cerrar mapa', onClick: opts.onClose })),
    h('p', { class: 'wm-hint muted' }, '🚶 Toca un lugar en el mapa o en la lista para caminar hasta allí.'),
    opts.activeQuest
      ? h('p', { class: 'wm-quest' }, `⭐ Misión: ${opts.activeQuest.title.es} — ${opts.activeQuest.prompt.es}`)
      : null,
    h('div', { class: 'wm-map' },
      h('div', { class: 'wm-island' }),
      ...pins,
      playerDot),
    h('div', { class: 'wm-list' },
      ...MAP_DESTINATIONS.map((d) => h('button', {
        type: 'button',
        class: 'wm-row',
        title: `${d.label} — ${d.sub}`,
        'aria-label': `Caminar hasta ${d.label} — ${d.sub}`,
        onclick: () => opts.onWalkTo(d.id),
      },
      h('span', { class: 'wm-row__title' }, `${d.emoji} ${d.label}`),
      h('span', { class: 'wm-row__sub' }, d.sub)))));

  const backdrop = h('div', {
    class: 'world-modal-backdrop',
    onclick: (e: MouseEvent) => { if (e.target === backdrop) opts.onClose(); },
  }, card);
  return backdrop;
}
