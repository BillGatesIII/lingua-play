import * as THREE from 'three';
import {
  CHAMELEONS,
  COLORS,
  generateRound,
  MAX_POTS,
  mix,
  mixFeedback,
  playfulClue,
  POTS,
  ROUND_LENGTH,
  togglePot,
  type ColorId,
  type PotId,
} from '../../games/colors/logic';
import { diagnoseColorMistake } from '../../shared/coach';
import { mulberry32, pick } from '../../shared/rng';
import { playSfx } from '../../shared/sfx';
import { speakEnglish } from '../../shared/voice';
import { Button } from '../../ui/components';
import { h } from '../../ui/dom';
import { LANDMARK_PADS, type CollisionWorld } from '../engine/terrain';
import { addInkOutline, createBlobShadow, createSignSprite, INK_COLOR, toonMat } from '../engine/toonMaterials';
import {
  awardStationReward,
  finishStationRound,
  makeStationSeed,
  pickUserData,
  renderStationHud,
  type StationContext,
  type WorldGameStation,
} from './stationBase';

export class ColorsStation3D implements WorldGameStation {
  readonly id = 'colors' as const;
  readonly title = 'Atelier Camaleón';
  readonly emoji = '🎨';
  readonly position: THREE.Vector3;
  readonly interactRadius = 7.5;
  readonly cameraPos: THREE.Vector3;
  readonly cameraLookAt: THREE.Vector3;
  readonly group = new THREE.Group();

  private readonly rng = mulberry32(makeStationSeed(0x1319));
  private ctx: StationContext | null = null;
  private active = false;
  private targets: ColorId[] = [];
  private index = 0;
  private bowl: PotId[] = [];
  private chameleonName: (typeof CHAMELEONS)[number] = CHAMELEONS[0];
  private done = false;
  private earned: string[] = [];
  private message: string | null = null;
  private mistakes = 0;

  private readonly chameleonMat = toonMat(0xe2e8f0);
  private readonly liquidMat = toonMat(0xe2e8f0);
  private readonly chameleonGroup = new THREE.Group();
  private readonly potGroups = new Map<PotId, THREE.Group>();
  private happyTimer = 0;
  private animTime = 0;

  constructor(collisions: CollisionWorld) {
    const pad = LANDMARK_PADS.colors;
    this.position = new THREE.Vector3(pad.x, pad.height, pad.z);
    this.group.position.copy(this.position);
    this.cameraPos = new THREE.Vector3(pad.x, pad.height + 5.2, pad.z + 10.8);
    this.cameraLookAt = new THREE.Vector3(pad.x, pad.height + 1.6, pad.z + 0.1);

    // Painter's stone pedestal
    const rock = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.8, 0.9, 10), toonMat(0x9a91b5));
    rock.position.set(0, 0.45, -1.6);
    rock.receiveShadow = true;
    rock.castShadow = true;
    this.group.add(rock);

    const banner = createSignSprite('🎨 Atelier Camaleón', {
      bg: '#bdf5d2',
      fg: '#17734b',
      border: '#1f1b3d',
      width: 340,
      height: 80,
      fontSize: 34,
      worldWidth: 4.5,
    });
    banner.position.set(0, 4.9, -1.4);
    this.group.add(banner);

    // Chunky articulated 3D chameleon on rock
    this.chameleonGroup.position.set(0, 0.9, -1.6);
    const body = new THREE.Mesh(new THREE.SphereGeometry(1.15, 16, 12), this.chameleonMat);
    body.scale.set(1.45, 0.92, 0.85);
    body.position.y = 1.05;
    body.castShadow = true;
    addInkOutline(body, 1.045);

    const head = new THREE.Mesh(new THREE.ConeGeometry(0.75, 1.35, 8), this.chameleonMat);
    head.rotation.z = -Math.PI * 0.48;
    head.position.set(1.72, 1.32, 0);
    head.castShadow = true;
    addInkOutline(head, 1.045);

    const tail = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.2, 8, 14, Math.PI * 1.45), this.chameleonMat);
    tail.position.set(-1.65, 0.98, 0);
    tail.rotation.z = 0.6;
    addInkOutline(tail, 1.04);

    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 10), toonMat(0xffffff));
      eye.position.set(1.55, 1.62, side * 0.42);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), toonMat(INK_COLOR));
      pupil.position.set(0.14, 0, side * 0.14);
      eye.add(pupil);
      this.chameleonGroup.add(eye);
    }
    this.chameleonGroup.add(body, head, tail);
    this.group.add(this.chameleonGroup);

    // Mixing cauldron in front of the chameleon
    const cauldron = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 0.82, 0.9, 14), toonMat(0x2c2748));
    cauldron.position.set(0, 0.45, 1.1);
    cauldron.castShadow = true;
    addInkOutline(cauldron, 1.045);
    const liquid = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.0, 0.12, 14), this.liquidMat);
    liquid.position.set(0, 0.88, 1.1);
    this.group.add(cauldron, liquid);

    // 5 Interactive 3D Paint Pots arranged in a front arc
    POTS.forEach((potId, idx) => {
      const angle = ((idx - 2) / 2.2) * 0.95;
      const g = new THREE.Group();
      g.position.set(Math.sin(angle) * 3.8, 0, Math.cos(angle) * 2.8 + 0.6);
      g.add(createBlobShadow(0.75));
      const bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.45, 0.78, 12), toonMat(COLORS[potId].hex));
      bucket.position.y = 0.4;
      bucket.castShadow = true;
      addInkOutline(bucket, 1.06);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.54, 0.06, 6, 14), toonMat(0xffffff));
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 0.78;
      const lbl = createSignSprite(COLORS[potId].name.es, {
        bg: '#ffffff',
        fg: '#1f1b3d',
        width: 170,
        height: 60,
        fontSize: 30,
        worldWidth: 1.5,
      });
      lbl.position.y = 1.32;
      g.add(bucket, rim, lbl);
      g.userData.potId = potId;
      this.potGroups.set(potId, g);
      this.group.add(g);
    });

    collisions.addCircle(pad.x, pad.z - 1.6, 3.0);
  }

  enter(ctx: StationContext): void {
    this.ctx = ctx;
    this.active = true;
    this.targets = generateRound(this.rng);
    this.index = 0;
    this.done = false;
    this.earned = [];
    this.startChameleon();
  }

  exit(): void {
    this.active = false;
    this.ctx = null;
  }

  private startChameleon(): void {
    this.bowl = [];
    this.mistakes = 0;
    this.message = null;
    this.chameleonName = pick(this.rng, CHAMELEONS);
    this.liquidMat.color.set(0xedf2f7);
    this.chameleonMat.color.set(0xe2e8f0);
    const target = this.targets[this.index];
    speakEnglish(playfulClue(target, this.index, 'en', this.index), { mode: 'event', role: 'event' });
    this.renderHud();
  }

  private tapPot(pot: PotId): void {
    if (this.done || !this.ctx) return;
    this.bowl = togglePot(this.bowl, pot, MAX_POTS);
    playSfx('splash');
    const mixed = mix(this.bowl);
    const hex = mixed ? COLORS[mixed].hex : '#e2e8f0';
    this.liquidMat.color.set(hex);
    speakEnglish(COLORS[pot].name.en, { mode: 'click' });
    this.message = null;
    this.renderHud();
  }

  private paint(): void {
    if (this.done || !this.ctx) return;
    const mixed = mix(this.bowl);
    if (!mixed) {
      playSfx('oops');
      this.message = 'Primero elige al menos un bote de pintura.';
      this.renderHud();
      return;
    }
    const hex = COLORS[mixed].hex;
    this.chameleonMat.color.set(hex);
    const target = this.targets[this.index];
    if (mixed === target) {
      playSfx('levelUp');
      this.happyTimer = 1.0;
      const emoji = COLORS[target].emoji;
      this.earned.push(emoji);
      awardStationReward(this.ctx, (p) => {
        p.colors.painted += 1;
        if (!p.colors.colours.includes(emoji)) p.colors.colours.push(emoji);
      });
      this.index += 1;
      if (this.index >= ROUND_LENGTH) {
        this.done = true;
        finishStationRound(this.ctx);
      } else {
        this.startChameleon();
        this.message = `🎨 ¡Perfecto! ${COLORS[target].name.es} listo.`;
      }
    } else {
      this.mistakes += 1;
      playSfx('oops');
      const fb = mixFeedback(mixed, this.rng);
      const advice = diagnoseColorMistake(target, this.bowl);
      this.message = fb.es;
      speakEnglish(this.mistakes >= 2 ? advice.hint : fb.en, { mode: 'event', role: 'event' });
    }
    this.renderHud();
  }

  private clearBowl(): void {
    this.bowl = [];
    this.liquidMat.color.set(0xedf2f7);
    this.chameleonMat.color.set(0xe2e8f0);
    playSfx('remove');
    this.message = null;
    this.renderHud();
  }

  private renderHud(): void {
    if (!this.ctx || !this.active) return;
    const ctx = this.ctx;
    if (this.done) {
      renderStationHud(ctx.hudRoot, {
        title: '🎨 Atelier Camaleón',
        noun: 'Camaleón',
        index: ROUND_LENGTH,
        total: ROUND_LENGTH,
        onExit: () => ctx.exitStation(),
        endCard: {
          title: '🌈 ¡Galería completa!',
          art: h('p', { class: 'big-emoji' }, this.earned.join(' ')),
          body: `¡Pintaste ${ROUND_LENGTH} camaleones preciosos!`,
          againLabel: 'Pintar de nuevo',
          againVoice: 'Paint again',
          onAgain: () => {
            this.targets = generateRound(this.rng);
            this.index = 0;
            this.done = false;
            this.earned = [];
            this.startChameleon();
          },
          onBreakChange: () => this.renderHud(),
        },
      });
      return;
    }

    const target = this.targets[this.index];
    const bowlEmojis = this.bowl.map((p) => COLORS[p].emoji).join(' + ');
    renderStationHud(ctx.hudRoot, {
      title: '🎨 Atelier Camaleón',
      noun: 'Camaleón',
      index: this.index,
      total: ROUND_LENGTH,
      bubble: {
        emoji: this.chameleonName.emoji,
        name: this.chameleonName.name.es,
        englishName: this.chameleonName.name.en,
        text: playfulClue(target, this.index, 'es', this.index),
        englishText: playfulClue(target, this.index, 'en', this.index),
        extra: h('p', { class: 'st-hud__chip' }, bowlEmojis ? `Mezcla: ${bowlEmojis}` : 'Toca los botes 3D para mezclar'),
      },
      message: this.message,
      actions: [
        ...POTS.map((p) => Button(`${COLORS[p].emoji} ${COLORS[p].name.es}`, { variant: 'ghost', onClick: () => this.tapPot(p) })),
        Button('🫧 Vaciar', { variant: 'ghost', onClick: () => this.clearBowl() }),
        Button('🎨 Pintar', { variant: 'primary', large: true, disabled: this.bowl.length === 0, onClick: () => this.paint() }),
      ],
      onExit: () => ctx.exitStation(),
    });
  }

  onPointerMove(raycaster: THREE.Raycaster): string | null {
    const hits = raycaster.intersectObjects([...this.potGroups.values()], true);
    if (hits.length === 0) return null;
    const pot = pickUserData<PotId>(hits[0].object, 'potId');
    return pot ? `${COLORS[pot].emoji} ${COLORS[pot].name.es}` : null;
  }

  onPointerClick(raycaster: THREE.Raycaster): boolean {
    const hits = raycaster.intersectObjects([...this.potGroups.values()], true);
    if (hits.length === 0) return false;
    const pot = pickUserData<PotId>(hits[0].object, 'potId');
    if (!pot) return false;
    this.tapPot(pot);
    return true;
  }

  update(dt: number): void {
    this.animTime += dt;
    if (this.happyTimer > 0) {
      this.happyTimer -= dt;
      this.chameleonGroup.position.y = 0.9 + Math.abs(Math.sin(this.animTime * 12)) * 0.55;
      this.chameleonGroup.rotation.y += dt * 4.5;
    } else {
      this.chameleonGroup.position.y = 0.9 + Math.sin(this.animTime * 2) * 0.05;
      this.chameleonGroup.rotation.y = Math.sin(this.animTime * 0.7) * 0.28;
    }
    this.potGroups.forEach((g, potId) => {
      const active = this.bowl.includes(potId);
      g.position.y = active ? 0.28 + Math.sin(this.animTime * 5) * 0.06 : 0;
    });
  }
}
