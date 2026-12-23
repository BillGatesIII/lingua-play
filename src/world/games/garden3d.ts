import * as THREE from 'three';
import {
  FLOWERS,
  GARDEN_LENGTH,
  gardenMistake,
  generatePattern,
  isPatternSolved,
  type PatternPuzzle,
} from '../../games/garden/logic';
import { diagnosePatternMistake } from '../../shared/coach';
import { mulberry32, shuffle } from '../../shared/rng';
import { playSfx } from '../../shared/sfx';
import { speakEnglish } from '../../shared/voice';
import { Button } from '../../ui/components';
import { h } from '../../ui/dom';
import { LANDMARK_PADS, type CollisionWorld } from '../engine/terrain';
import { addInkOutline, createBlobShadow, createCanvasBadgeTexture, createSignSprite, toonMat } from '../engine/toonMaterials';
import {
  awardStationReward,
  clearGroup,
  finishStationRound,
  makeStationSeed,
  pickUserData,
  renderStationHud,
  type StationContext,
  type WorldGameStation,
} from './stationBase';

export class GardenStation3D implements WorldGameStation {
  readonly id = 'garden' as const;
  readonly title = 'Jardín de Maya';
  readonly emoji = '🌷';
  readonly position: THREE.Vector3;
  readonly interactRadius = 7.8;
  readonly cameraPos: THREE.Vector3;
  readonly cameraLookAt: THREE.Vector3;
  readonly group = new THREE.Group();

  private readonly rng = mulberry32(makeStationSeed(0x6133));
  private ctx: StationContext | null = null;
  private active = false;
  private index = 0;
  private roundFlowers: string[] = [];
  private puzzle: PatternPuzzle = generatePattern(this.rng, 0);
  private done = false;
  private earned: string[] = [];
  private message: string | null = null;
  private mistakes = 0;

  private readonly bedsGroup = new THREE.Group();
  private readonly banner: THREE.Sprite;
  private readonly packetsGroup = new THREE.Group();
  private readonly packetMeshes = new Map<number, THREE.Group>();
  private readonly beeSprite: THREE.Sprite;
  private animTime = 0;

  constructor(collisions: CollisionWorld) {
    const pad = LANDMARK_PADS.garden;
    this.position = new THREE.Vector3(pad.x, pad.height, pad.z);
    this.group.position.copy(this.position);
    this.cameraPos = new THREE.Vector3(pad.x, pad.height + 5.2, pad.z + 11.2);
    this.cameraLookAt = new THREE.Vector3(pad.x, pad.height + 1.4, pad.z + 0.2);

    // Sunlit soil bed
    const bed = new THREE.Mesh(new THREE.BoxGeometry(9.8, 0.35, 3.2), toonMat(0x8d5b34));
    bed.position.set(0, 0.17, -1.0);
    bed.receiveShadow = true;
    this.group.add(bed);

    this.banner = createSignSprite('🌷 Jardín de Maya', {
      bg: '#bdf5d2',
      fg: '#17734b',
      width: 340,
      height: 80,
      fontSize: 34,
      worldWidth: 4.4,
    });
    this.banner.position.set(0, 4.6, -1.5);
    this.group.add(this.banner);

    this.beeSprite = createSignSprite('🐝', { bg: '#ffd23f', width: 112, height: 112, shape: 'circle', fontSize: 64, worldWidth: 1.3 });
    this.beeSprite.position.set(0, 2.42, -1.0);
    this.group.add(this.beeSprite);

    this.group.add(this.bedsGroup, this.packetsGroup);
    collisions.addCircle(pad.x, pad.z - 1.0, 2.2);
  }

  enter(ctx: StationContext): void {
    this.ctx = ctx;
    this.active = true;
    this.banner.visible = false;
    this.index = 0;
    this.done = false;
    this.earned = [];
    this.roundFlowers = shuffle(this.rng, FLOWERS).slice(0, GARDEN_LENGTH);
    this.startPattern();
  }

  exit(): void {
    this.active = false;
    this.banner.visible = true;
    this.ctx = null;
  }

  private startPattern(): void {
    this.puzzle = generatePattern(this.rng, this.index);
    this.mistakes = 0;
    this.message = null;
    this.rebuildBeds();
    this.rebuildPackets();
    speakEnglish(this.puzzle.instruction.en, { mode: 'event', role: 'event' });
    this.renderHud();
  }

  private rebuildBeds(): void {
    clearGroup(this.bedsGroup);
    const count = this.puzzle.slots.length;
    const spacing = count >= 5 ? 1.8 : 2.25;
    const flowerColors = [0xff6b6b, 0xffd23f, 0xff9ecb, 0x5b3df5, 0x2f9e44];

    this.puzzle.slots.forEach((val, idx) => {
      const g = new THREE.Group();
      const x = (idx - (count - 1) / 2) * spacing;
      g.position.set(x, 0.35, -1.0);

      const pot = new THREE.Mesh(
        new THREE.CylinderGeometry(0.68, 0.5, 0.85, 10),
        toonMat(val === null ? 0xffd23f : 0xd97742),
      );
      pot.position.y = 0.42;
      pot.castShadow = true;
      addInkOutline(pot, 1.05);
      g.add(pot);

      if (val !== null) {
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.9, 6), toonMat(0x17734b));
        stem.position.y = 1.2;
        const blossom = new THREE.Mesh(
          new THREE.DodecahedronGeometry(0.45 + Math.min(0.25, val * 0.01)),
          toonMat(flowerColors[idx % flowerColors.length]),
        );
        blossom.position.y = 1.75;
        blossom.castShadow = true;
        g.add(stem, blossom);
      } else {
        this.beeSprite.position.set(x, 2.42, -1.0);
      }

      const plaque = createSignSprite(val === null ? '?' : String(val), {
        bg: val === null ? '#ffd23f' : '#ffffff',
        fg: '#1f1b3d',
        width: 112,
        height: 112,
        shape: 'circle',
        fontSize: 58,
        worldWidth: 1.05,
      });
      plaque.position.set(0, 0.5, 0.72);
      g.add(plaque);
      this.bedsGroup.add(g);
    });
  }

  private rebuildPackets(): void {
    clearGroup(this.packetsGroup);
    this.packetMeshes.clear();

    this.puzzle.choices.forEach((choice, idx) => {
      const g = new THREE.Group();
      const x = (idx - (this.puzzle.choices.length - 1) / 2) * 2.15;
      g.position.set(x, 0, 2.0);
      g.add(createBlobShadow(0.75));
      const packet = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.05, 0.45), toonMat(0xfffaf0));
      packet.position.y = 0.55;
      packet.castShadow = true;
      addInkOutline(packet, 1.06);
      const face = new THREE.Mesh(
        new THREE.PlaneGeometry(1.18, 0.94),
        new THREE.MeshBasicMaterial({
          map: createCanvasBadgeTexture(`🌱 ${choice}`, {
            bg: '#bdf5d2',
            fg: '#17734b',
            width: 160,
            height: 120,
            shape: 'rect',
            fontSize: 52,
          }),
        }),
      );
      face.position.set(0, 0.55, 0.24);
      g.add(packet, face);
      g.userData.choice = choice;
      this.packetMeshes.set(choice, g);
      this.packetsGroup.add(g);
    });
  }

  private choose(val: number): void {
    if (this.done || !this.ctx) return;
    if (isPatternSolved(this.puzzle, val)) {
      playSfx('levelUp');
      const flower = this.roundFlowers[this.index] ?? FLOWERS[this.index % FLOWERS.length];
      this.earned.push(flower);
      awardStationReward(this.ctx, (p) => {
        p.garden.planted += 1;
        if (!p.garden.flowers.includes(flower)) p.garden.flowers.push(flower);
      });
      this.index += 1;
      if (this.index >= GARDEN_LENGTH) {
        this.done = true;
        finishStationRound(this.ctx);
      } else {
        this.startPattern();
        this.message = `🌸 ¡Floreció! Siguiente serie.`;
      }
    } else {
      this.mistakes += 1;
      playSfx('oops');
      const fb = gardenMistake(this.rng);
      const advice = diagnosePatternMistake(this.puzzle, val);
      this.message = fb.text.es;
      speakEnglish(this.mistakes >= 2 ? advice.hint : fb.text.en, { mode: 'event', role: 'event' });
    }
    this.renderHud();
  }

  private renderHud(): void {
    if (!this.ctx || !this.active) return;
    const ctx = this.ctx;
    if (this.done) {
      renderStationHud(ctx.hudRoot, {
        title: '🌷 Jardín de Maya',
        noun: 'Maceta',
        stationId: this.id,
        earned: this.earned,
        index: GARDEN_LENGTH,
        total: GARDEN_LENGTH,
        onExit: () => ctx.exitStation(),
        endCard: {
          title: '🌻 ¡Jardín en flor!',
          art: h('p', { class: 'big-emoji' }, this.earned.join(' ')),
          body: `Completaste ${GARDEN_LENGTH} patrones de flores.`,
          againLabel: 'Plantar más',
          againVoice: 'Plant again',
          onAgain: () => {
            this.index = 0;
            this.done = false;
            this.earned = [];
            this.roundFlowers = shuffle(this.rng, FLOWERS).slice(0, GARDEN_LENGTH);
            this.startPattern();
          },
          onBreakChange: () => this.renderHud(),
        },
      });
      return;
    }

    const seq = this.puzzle.slots.map((s) => (s === null ? '?' : String(s))).join(' · ');
    renderStationHud(ctx.hudRoot, {
      title: '🌷 Jardín de Maya',
      noun: 'Maceta',
      stationId: this.id,
      earned: this.earned,
      index: this.index,
      total: GARDEN_LENGTH,
      bubble: {
        emoji: '🐝',
        name: 'Maya la abeja',
        englishName: 'Maya the bee',
        text: this.puzzle.instruction.es,
        englishText: this.puzzle.instruction.en,
        extra: h('p', { class: 'st-hud__chip' }, seq),
      },
      message: this.message,
      actions: this.puzzle.choices.map((c) => Button(`🌱 ${c}`, {
        variant: 'primary',
        onClick: () => this.choose(c),
      })),
      onExit: () => ctx.exitStation(),
    });
  }

  onPointerMove(raycaster: THREE.Raycaster): string | null {
    const hits = raycaster.intersectObjects([...this.packetMeshes.values()], true);
    if (hits.length === 0) return null;
    const choice = pickUserData<number>(hits[0].object, 'choice');
    return choice !== undefined ? `🌱 Semillas: ${choice}` : null;
  }

  onPointerClick(raycaster: THREE.Raycaster): boolean {
    const hits = raycaster.intersectObjects([...this.packetMeshes.values()], true);
    if (hits.length === 0) return false;
    const choice = pickUserData<number>(hits[0].object, 'choice');
    if (choice === undefined) return false;
    this.choose(choice);
    return true;
  }

  update(dt: number): void {
    this.animTime += dt;
    this.beeSprite.position.y = 2.42 + Math.sin(this.animTime * 4) * 0.22;
    this.packetMeshes.forEach((g) => {
      g.position.y = Math.sin(this.animTime * 2.5 + Number(g.userData.choice)) * 0.08;
    });
  }
}
