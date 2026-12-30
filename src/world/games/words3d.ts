import * as THREE from 'three';
import {
  generateWordPuzzle,
  isWordSolved,
  selectedWord,
  WORD_ROUND_LENGTH,
  wordClue,
  wordLetterCount,
  wordMistake,
  type WordPuzzle,
} from '../../games/words/logic';
import { diagnoseWordMistake } from '../../shared/coach';
import { mulberry32 } from '../../shared/rng';
import { playSfx } from '../../shared/sfx';
import { speakEnglish } from '../../shared/voice';
import { Button } from '../../ui/components';
import { h } from '../../ui/dom';
import { LANDMARK_PADS, type CollisionWorld } from '../engine/terrain';
import { addInkOutline, createCanvasBadgeTexture, createSignSprite, disposeObjectTree, toonMat } from '../engine/toonMaterials';
import {
  awardStationReward,
  clearGroup,
  finishStationRound,
  makeStationSeed,
  markShared,
  pickUserData,
  renderStationHud,
  type StationContext,
  type WorldGameStation,
} from './stationBase';

export class WordsStation3D implements WorldGameStation {
  readonly id = 'words' as const;
  readonly title = 'Torre del Búho';
  readonly emoji = '🔤';
  readonly position: THREE.Vector3;
  readonly interactRadius = 7.5;
  readonly cameraPos: THREE.Vector3;
  readonly cameraLookAt: THREE.Vector3;
  readonly group = new THREE.Group();

  private readonly rng = mulberry32(makeStationSeed(0x5031));
  private ctx: StationContext | null = null;
  private active = false;
  private index = 0;
  private puzzle: WordPuzzle = generateWordPuzzle(this.rng, 0, 'en');
  private selectedIds: number[] = [];
  private usedEmojis: string[] = [];
  private done = false;
  private earned: string[] = [];
  private message: string | null = null;
  private mistakes = 0;

  private readonly tilesGroup = new THREE.Group();
  private readonly banner: THREE.Sprite;
  private readonly slotsGroup = new THREE.Group();
  private readonly tileMeshes = new Map<number, THREE.Group>();
  private readonly sharedSlotGeo = markShared(new THREE.BoxGeometry(1, 0.35, 1.05));
  private readonly sharedSlotEmptyMat = markShared(toonMat(0xebe3ff));
  private readonly sharedSlotFilledMat = markShared(toonMat(0xffd23f));
  private readonly sharedTileBlockGeo = markShared(new THREE.BoxGeometry(1.05, 0.9, 0.85));
  private readonly sharedTileBlockMat = markShared(toonMat(0xffffff));
  private readonly sharedTileBlockUsedMat = markShared(toonMat(0xcbd5e1));
  private readonly sharedTileFaceGeo = markShared(new THREE.PlaneGeometry(0.92, 0.78));
  private readonly sharedTileTopGeo = markShared(new THREE.PlaneGeometry(0.92, 0.76));
  private pictureSprite: THREE.Sprite | null = null;
  private animTime = 0;

  constructor(collisions: CollisionWorld) {
    const pad = LANDMARK_PADS.words;
    this.position = new THREE.Vector3(pad.x, pad.height, pad.z);
    this.group.position.copy(this.position);
    this.cameraPos = new THREE.Vector3(pad.x, pad.height + 6.4, pad.z + 11.4);
    this.cameraLookAt = new THREE.Vector3(pad.x, pad.height + 1.4, pad.z + 1.0);

    // Wooden owl tower base (stepped back behind pedestals)
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.75, 4.0, 10), toonMat(0x9a6539));
    tower.position.set(0, 2.0, -4.6);
    tower.castShadow = true;
    addInkOutline(tower, 1.03);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(3.2, 2.2, 10), toonMat(0x0e7490));
    roof.position.set(0, 5.0, -4.6);
    roof.castShadow = true;
    this.group.add(tower, roof);

    const owl = createSignSprite('🦉', { bg: '#fffaf0', width: 128, height: 128, shape: 'circle', fontSize: 74, worldWidth: 1.65 });
    owl.position.set(-2.5, 4.0, -2.4);
    this.group.add(owl);

    this.banner = createSignSprite('🔤 Torre del Búho', {
      bg: '#bdeff7',
      fg: '#0e7490',
      width: 340,
      height: 80,
      fontSize: 34,
      worldWidth: 4.4,
    });
    this.banner.position.set(0, 6.8, -2.5);
    this.group.add(this.banner);

    this.group.add(this.slotsGroup, this.tilesGroup);
    collisions.addCircle(pad.x, pad.z - 3.2, 3.0);
  }

  enter(ctx: StationContext): void {
    this.ctx = ctx;
    this.active = true;
    this.banner.visible = false;
    this.index = 0;
    this.done = false;
    this.earned = [];
    this.usedEmojis = [];
    this.startPuzzle();
  }

  exit(): void {
    this.active = false;
    this.banner.visible = true;
    this.ctx = null;
  }

  private formatAttemptDisplay(attempt: string): string {
    const words = this.puzzle.answer.en.trim().split(/\s+/);
    let offset = 0;
    return words
      .map((w) => {
        const part = attempt.slice(offset, offset + w.length).padEnd(w.length, '_').split('').join(' ');
        offset += w.length;
        return part;
      })
      .join('   ·   ');
  }

  private startPuzzle(initialMessage: string | null = null, solvedWordEn?: string): void {
    this.puzzle = generateWordPuzzle(this.rng, this.index, 'en', this.usedEmojis);
    this.usedEmojis.push(this.puzzle.emoji);
    this.selectedIds = [];
    this.mistakes = 0;
    this.message = initialMessage;

    if (this.pictureSprite) {
      disposeObjectTree(this.pictureSprite);
      this.group.remove(this.pictureSprite);
    }
    this.pictureSprite = createSignSprite(this.puzzle.emoji, {
      bg: '#ffd23f',
      width: 160,
      height: 160,
      shape: 'circle',
      fontSize: 92,
      worldWidth: 1.9,
    });
    this.pictureSprite.position.set(0, 1.85, -1.35);
    this.pictureSprite.userData.speakWord = true;
    this.group.add(this.pictureSprite);

    this.rebuildSlots();
    this.rebuildTiles();
    const introSpeech = solvedWordEn
      ? `${solvedWordEn}! Next word: ${this.puzzle.answer.en}. ${wordClue(this.puzzle, 'en')}`
      : `${this.puzzle.answer.en}. ${wordClue(this.puzzle, 'en')}`;
    speakEnglish(introSpeech, { mode: 'event', role: 'event' });
    this.renderHud();
  }

  private rebuildSlots(): void {
    clearGroup(this.slotsGroup);
    const len = wordLetterCount(this.puzzle, 'en');
    const spacing = Math.min(1.3, 8.2 / Math.max(1, len));
    for (let i = 0; i < len; i++) {
      const ch = this.selectedIds[i] !== undefined
        ? (this.puzzle.tiles.find((t) => t.id === this.selectedIds[i])?.letter.toUpperCase() ?? '')
        : '';
      const ped = new THREE.Mesh(this.sharedSlotGeo, ch ? this.sharedSlotFilledMat : this.sharedSlotEmptyMat);
      ped.scale.x = spacing * 0.85;
      ped.position.set((i - (len - 1) / 2) * spacing, 0.25, 0.5);
      this.slotsGroup.add(ped);
      if (ch) {
        const lbl = createSignSprite(ch, { bg: '#ffd23f', fg: '#1f1b3d', width: 96, height: 96, fontSize: 58, worldWidth: spacing * 0.82 });
        lbl.position.set(ped.position.x, 1.05, 0.5);
        this.slotsGroup.add(lbl);
      }
    }
  }

  private rebuildTiles(): void {
    clearGroup(this.tilesGroup);
    this.tileMeshes.clear();
    const tiles = this.puzzle.tiles;
    const perRow = Math.min(6, Math.ceil(tiles.length / 2));
    const totalRows = Math.ceil(tiles.length / perRow);
    const zStart = totalRows >= 3 ? 1.95 : 2.2;
    const zStep = totalRows >= 3 ? 1.18 : 1.35;
    tiles.forEach((tile, idx) => {
      const row = Math.floor(idx / perRow);
      const col = idx % perRow;
      const g = new THREE.Group();
      const rowCount = Math.min(perRow, tiles.length - row * perRow);
      g.position.set((col - (rowCount - 1) / 2) * 1.38, 0, zStart + row * zStep);

      const used = this.selectedIds.includes(tile.id);
      const block = new THREE.Mesh(
        this.sharedTileBlockGeo,
        used ? this.sharedTileBlockUsedMat : this.sharedTileBlockMat,
      );
      block.position.y = 0.45;
      block.castShadow = true;
      addInkOutline(block, 1.05);
      const faceTex = createCanvasBadgeTexture(tile.letter.toUpperCase(), {
        bg: used ? '#e2e8f0' : '#bdeff7',
        fg: '#1f1b3d',
        width: 112,
        height: 112,
        shape: 'rect',
        fontSize: 64,
      });
      const faceMat = new THREE.MeshBasicMaterial({ map: faceTex });
      const face = new THREE.Mesh(this.sharedTileFaceGeo, faceMat);
      face.position.set(0, 0.48, 0.44);
      const topFace = new THREE.Mesh(this.sharedTileTopGeo, faceMat);
      topFace.rotation.x = -Math.PI / 2;
      topFace.position.set(0, 0.915, 0);
      g.add(block, face, topFace);
      g.visible = !used;
      g.userData.tileId = tile.id;
      this.tileMeshes.set(tile.id, g);
      this.tilesGroup.add(g);
    });
  }

  private pickTile(id: number): void {
    const maxLen = wordLetterCount(this.puzzle, 'en');
    if (this.selectedIds.includes(id) || this.selectedIds.length >= maxLen) return;
    this.selectedIds.push(id);
    playSfx('pop');
    const tile = this.puzzle.tiles.find((t) => t.id === id);
    if (tile) speakEnglish(tile.letter.toUpperCase(), { mode: 'click' });
    this.rebuildSlots();
    this.rebuildTiles();
    this.message = null;
    this.renderHud();
  }

  private backspace(): void {
    if (this.selectedIds.length === 0) return;
    this.selectedIds.pop();
    playSfx('remove');
    this.rebuildSlots();
    this.rebuildTiles();
    this.renderHud();
  }

  private check(): void {
    if (this.done || !this.ctx) return;
    const len = wordLetterCount(this.puzzle, 'en');
    if (this.selectedIds.length < len) return;
    const attempt = selectedWord(this.puzzle, this.selectedIds);
    if (isWordSolved(this.puzzle, this.selectedIds, 'en')) {
      playSfx('levelUp');
      const badge = this.puzzle.emoji;
      const solvedEn = this.puzzle.answer.en;
      const solvedEs = this.puzzle.answer.es;
      this.earned.push(badge);
      const newGear = awardStationReward(this.ctx, (p) => {
        p.words.solved += 1;
        if (!p.words.badges.includes(badge)) p.words.badges.push(badge);
      });
      this.index += 1;
      if (this.index >= WORD_ROUND_LENGTH) {
        this.done = true;
        if (newGear.length === 0) {
          speakEnglish(solvedEn, { mode: 'event', role: 'event' });
        }
        finishStationRound(this.ctx);
        this.renderHud();
      } else {
        this.startPuzzle(`🎉 ¡Genial! «${solvedEn}» = ${solvedEs}. Siguiente palabra.`, solvedEn);
      }
      return;
    } else {
      this.mistakes += 1;
      playSfx('oops');
      const fb = wordMistake(attempt || '?', this.rng);
      const advice = diagnoseWordMistake(this.puzzle, attempt, 'en');
      this.message = fb.es;
      speakEnglish(this.mistakes >= 2 ? advice.hint : fb.en, { mode: 'event', role: 'event' });
    }
    this.renderHud();
  }

  private renderHud(): void {
    if (!this.ctx || !this.active) return;
    const ctx = this.ctx;
    if (this.done) {
      renderStationHud(ctx.hudRoot, {
        title: '🔤 Torre del Búho',
        noun: 'Palabra',
        stationId: this.id,
        earned: this.earned,
        index: WORD_ROUND_LENGTH,
        total: WORD_ROUND_LENGTH,
        onExit: () => ctx.exitStation(),
        endCard: {
          title: '🦉 ¡Taller de palabras completo!',
          art: h('p', { class: 'big-emoji' }, this.earned.join(' ')),
          body: `¡Escribiste ${WORD_ROUND_LENGTH} palabras en inglés!`,
          againLabel: 'Más palabras',
          againVoice: 'More words',
          onAgain: () => {
            this.index = 0;
            this.done = false;
            this.earned = [];
            this.usedEmojis = [];
            this.startPuzzle();
          },
          onBreakChange: () => this.renderHud(),
        },
      });
      return;
    }

    const attempt = selectedWord(this.puzzle, this.selectedIds).toUpperCase();
    const len = wordLetterCount(this.puzzle, 'en');
    const isFull = this.selectedIds.length >= len;
    renderStationHud(ctx.hudRoot, {
      title: '🔤 Torre del Búho',
      noun: 'Palabra',
      stationId: this.id,
      earned: this.earned,
      index: this.index,
      total: WORD_ROUND_LENGTH,
      bubble: {
        emoji: '🦉',
        name: 'Berta el búho',
        englishName: 'Berta the owl',
        text: `${this.puzzle.emoji} ${wordClue(this.puzzle, 'es')}`,
        englishText: `${this.puzzle.answer.en}. ${wordClue(this.puzzle, 'en')}`,
        extra: h('p', { class: 'st-hud__chip' }, `${this.formatAttemptDisplay(attempt)} · 🇪🇸 ${this.puzzle.answer.es}`),
      },
      message: this.message,
      actions: [
        Button('🔊 Escuchar', {
          variant: 'secondary',
          focusKey: 'words-listen',
          ariaLabel: 'Escuchar la palabra en inglés',
          onClick: (e) => speakEnglish(this.puzzle.answer.en, { anchor: e.currentTarget as HTMLElement, mode: 'click' }),
        }),
        ...this.puzzle.tiles.map((t) => Button(t.letter.toUpperCase(), {
          variant: 'ghost',
          focusKey: `words-tile-${t.id}`,
          disabled: isFull || this.selectedIds.includes(t.id),
          onClick: () => this.pickTile(t.id),
        })),
        Button('⌫ Borrar', {
          variant: 'ghost',
          focusKey: 'words-backspace',
          disabled: this.selectedIds.length === 0,
          onClick: () => this.backspace(),
        }),
        Button('✨ Comprobar', {
          variant: 'primary',
          large: true,
          focusKey: 'words-check',
          disabled: !isFull,
          onClick: () => this.check(),
        }),
      ],
      onExit: () => ctx.exitStation(),
    });
  }

  onPointerMove(raycaster: THREE.Raycaster): string | null {
    if (!this.active || this.done) return null;
    if (this.pictureSprite && raycaster.intersectObject(this.pictureSprite, false).length > 0) {
      return `🔊 Escuchar (${this.puzzle.answer.es})`;
    }
    const hits = raycaster.intersectObjects([...this.tileMeshes.values()], true);
    if (hits.length === 0) return null;
    const tileId = pickUserData<number>(hits[0].object, 'tileId');
    const tile = this.puzzle.tiles.find((t) => t.id === tileId);
    return tile ? `Letra ${tile.letter.toUpperCase()}` : null;
  }

  onPointerClick(raycaster: THREE.Raycaster): boolean {
    if (!this.active || this.done) return false;
    if (this.pictureSprite && raycaster.intersectObject(this.pictureSprite, false).length > 0) {
      playSfx('pop');
      speakEnglish(this.puzzle.answer.en, { mode: 'click' });
      return true;
    }
    const hits = raycaster.intersectObjects([...this.tileMeshes.values()], true);
    if (hits.length === 0) return false;
    const tileId = pickUserData<number>(hits[0].object, 'tileId');
    if (tileId === undefined) return false;
    this.pickTile(tileId);
    return true;
  }

  onKeyDown(e: KeyboardEvent): boolean {
    if (!this.active || this.done) return false;
    if (e.key === 'Backspace') { this.backspace(); return true; }
    if (e.key === 'Enter') {
      const target = e.target instanceof Element ? e.target : null;
      if (e.defaultPrevented || target?.closest('button, a, [role="button"]')) return false;
      if (this.selectedIds.length === wordLetterCount(this.puzzle, 'en')) {
        this.check();
        return true;
      }
      return false;
    }
    if (e.key.length === 1 && /^[a-zA-Z]$/.test(e.key)) {
      const ch = e.key.toLowerCase();
      const avail = this.puzzle.tiles.find((t) => !this.selectedIds.includes(t.id) && t.letter.toLowerCase() === ch);
      if (avail) {
        this.pickTile(avail.id);
        return true;
      }
    }
    return false;
  }

  update(dt: number): void {
    this.animTime += dt;
    if (this.pictureSprite) {
      this.pictureSprite.position.y = 1.85 + Math.sin(this.animTime * 2.4) * 0.14;
    }
  }
}
