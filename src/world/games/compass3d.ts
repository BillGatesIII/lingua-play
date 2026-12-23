import * as THREE from 'three';
import {
  clueText,
  DIR_NAMES,
  distance,
  generateLevel,
  JUNK,
  step,
  temperature,
  TEMPERATURE_TEXT,
  temperatureTrend,
  TREASURES,
  VOYAGE_LENGTH,
  type Dir,
  type Level,
  type Pos,
} from '../../games/compass/logic';
import { diagnoseDigMistake } from '../../shared/coach';
import { mulberry32, pick, shuffle } from '../../shared/rng';
import { playSfx } from '../../shared/sfx';
import { speakEnglish } from '../../shared/voice';
import { Button } from '../../ui/components';
import { h } from '../../ui/dom';
import { LANDMARK_PADS, WATER_Y, type CollisionWorld } from '../engine/terrain';
import { addInkOutline, createCanvasBadgeTexture, createSignSprite, toonMat } from '../engine/toonMaterials';
import {
  awardStationReward,
  clearGroup,
  finishStationRound,
  makeStationSeed,
  renderStationHud,
  type StationContext,
  type WorldGameStation,
} from './stationBase';

const CELL_SIZE = 2.6;

export class CompassStation3D implements WorldGameStation {
  readonly id = 'compass' as const;
  readonly title = 'Bahía de la Brújula';
  readonly emoji = '🧭';
  readonly position: THREE.Vector3;
  readonly interactRadius = 8.0;
  readonly cameraPos: THREE.Vector3;
  readonly cameraLookAt: THREE.Vector3;
  readonly group = new THREE.Group();

  private readonly rng = mulberry32(makeStationSeed(0x4711));
  private ctx: StationContext | null = null;
  private active = false;
  private index = 0;
  private roundTreasures: string[] = [];
  private level: Level = generateLevel(this.rng, 0);
  private boatPos: Pos = { x: 1, y: 1 };
  private stepsLeft = 5;
  private prevDist: number | null = null;
  private windTaken = false;
  private done = false;
  private earned: string[] = [];
  private message: string | null = null;
  private mistakes = 0;

  private readonly lagoonGroup = new THREE.Group();
  private readonly banner: THREE.Sprite;
  private readonly tileMeshes = new Map<string, THREE.Mesh>();
  private readonly propsGroup = new THREE.Group();
  private readonly boatGroup = new THREE.Group();
  private boatWorldPos = new THREE.Vector3();
  private boatTargetWorld = new THREE.Vector3();
  private animTime = 0;

  constructor(collisions: CollisionWorld) {
    const pad = LANDMARK_PADS.compass;
    this.position = new THREE.Vector3(pad.x, pad.height, pad.z);
    this.group.position.copy(this.position);

    // Dock extending across the shore edge toward the southern lagoon
    const dock = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.36, 9.6), toonMat(0x9a6539));
    dock.position.set(0, 0.15, 4.4);
    dock.receiveShadow = true;
    dock.castShadow = true;
    this.group.add(dock);

    // Wooden dock pilings grounded down into the lagoon seabed
    const pilingGeo = new THREE.CylinderGeometry(0.24, 0.28, 3.2, 7);
    const pilingMat = toonMat(0x6e4423);
    for (const px of [-3.1, 3.1]) {
      for (const pz of [5.2, 8.6]) {
        const piling = new THREE.Mesh(pilingGeo, pilingMat);
        piling.position.set(px, -1.25, pz);
        piling.castShadow = true;
        this.group.add(piling);
      }
    }

    this.banner = createSignSprite('🧭 Bahía de la Brújula', {
      bg: '#bdeff7',
      fg: '#0e7490',
      border: '#1f1b3d',
      width: 340,
      height: 80,
      fontSize: 34,
      worldWidth: 4.5,
    });
    this.banner.position.set(0, 3.6, 0.5);
    this.group.add(this.banner);

    // Lagoon grid centered south of the dock entirely in deep turquoise water
    this.lagoonGroup.position.set(0, WATER_Y - pad.height + 0.32, 20.5);
    this.group.add(this.lagoonGroup);

    this.cameraPos = new THREE.Vector3(pad.x, pad.height + 26.0, pad.z + 42.5);
    this.cameraLookAt = new THREE.Vector3(pad.x, WATER_Y, pad.z + 20.0);

    // Build 7x7 clickable water tiles
    const size = 7;
    const half = ((size - 1) * CELL_SIZE) / 2;
    for (let x = 1; x <= size; x++) {
      for (let y = 1; y <= size; y++) {
        const tile = new THREE.Mesh(
          new THREE.BoxGeometry(CELL_SIZE - 0.16, 0.12, CELL_SIZE - 0.16),
          toonMat(0x1db1d8, { transparent: true, opacity: 0.78 }),
        );
        tile.position.set((x - 1) * CELL_SIZE - half, 0, (size - y) * CELL_SIZE - half);
        tile.userData.gridX = x;
        tile.userData.gridY = y;
        this.tileMeshes.set(`${x},${y}`, tile);
        this.lagoonGroup.add(tile);
      }
    }

    // Coordinate edge buoys (1..7)
    for (let i = 1; i <= 7; i++) {
      const xLbl = createSignSprite(String(i), { bg: '#ffd23f', width: 96, height: 96, shape: 'circle', fontSize: 52, worldWidth: 1.05 });
      xLbl.position.set((i - 1) * CELL_SIZE - half, 0.7, half + 1.6);
      this.lagoonGroup.add(xLbl);

      const yLbl = createSignSprite(String(i), { bg: '#bdeff7', width: 96, height: 96, shape: 'circle', fontSize: 52, worldWidth: 1.05 });
      yLbl.position.set(-half - 1.6, 0.7, (7 - i) * CELL_SIZE - half);
      this.lagoonGroup.add(yLbl);
    }

    // Cardinal direction signs
    const nSign = createSignSprite('N ↑', { bg: '#ff6b6b', fg: '#ffffff', width: 128, height: 72, fontSize: 40, worldWidth: 2.0 });
    nSign.position.set(0, 1.4, -half - 2.3);
    const sSign = createSignSprite('S ↓', { bg: '#0e7490', fg: '#ffffff', width: 128, height: 72, fontSize: 40, worldWidth: 2.0 });
    sSign.position.set(0, 1.4, half + 3.0);
    const eSign = createSignSprite('E →', { bg: '#ffd23f', fg: '#1f1b3d', width: 128, height: 72, fontSize: 40, worldWidth: 2.0 });
    eSign.position.set(half + 2.4, 1.4, 0);
    const wSign = createSignSprite('O ←', { bg: '#ffd23f', fg: '#1f1b3d', width: 128, height: 72, fontSize: 40, worldWidth: 2.0 });
    wSign.position.set(-half - 3.2, 1.4, 0);
    this.lagoonGroup.add(nSign, sSign, eSign, wSign);

    this.lagoonGroup.add(this.propsGroup);

    // 3D sailboat
    const hull = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.48, 2.0), toonMat(0xc98e4c));
    hull.position.y = 0.28;
    hull.castShadow = true;
    addInkOutline(hull, 1.05);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.1, 6), toonMat(0x8d5b34));
    mast.position.y = 1.3;
    const sail = new THREE.Mesh(new THREE.ConeGeometry(0.88, 1.5, 3), toonMat(0xfffaf0));
    sail.position.set(0.24, 1.5, 0.1);
    sail.rotation.y = Math.PI / 2;
    this.boatGroup.add(hull, mast, sail);
    this.lagoonGroup.add(this.boatGroup);

    // Initial parked position beside dock
    this.boatGroup.position.set(0, 0.2, -half - 0.8);
    collisions.addCircle(pad.x - 3.4, pad.z + 1.0, 0.9);
    collisions.addCircle(pad.x + 3.4, pad.z + 1.0, 0.9);
  }

  private gridToLocal(p: Pos): THREE.Vector3 {
    const half = (6 * CELL_SIZE) / 2;
    return new THREE.Vector3((p.x - 1) * CELL_SIZE - half, 0.22, (7 - p.y) * CELL_SIZE - half);
  }

  enter(ctx: StationContext): void {
    this.ctx = ctx;
    this.active = true;
    this.banner.visible = false;
    this.index = 0;
    this.done = false;
    this.earned = [];
    this.roundTreasures = shuffle(this.rng, TREASURES).slice(0, VOYAGE_LENGTH);
    this.startLevel();
  }

  exit(): void {
    this.active = false;
    this.banner.visible = true;
    this.ctx = null;
  }

  private startLevel(): void {
    this.level = generateLevel(this.rng, this.index);
    this.boatPos = { ...this.level.start };
    this.stepsLeft = this.level.budget;
    this.prevDist = null;
    this.windTaken = false;
    this.mistakes = 0;
    this.message = null;

    this.boatWorldPos.copy(this.gridToLocal(this.boatPos));
    this.boatTargetWorld.copy(this.boatWorldPos);
    this.boatGroup.position.copy(this.boatWorldPos);

    this.rebuildProps();
    this.highlightAdjacent();
    speakEnglish(clueText(this.level.clue, 'en'), { mode: 'event', role: 'event' });
    this.renderHud();
  }

  private restart(): void {
    if (this.done) return;
    this.boatPos = { ...this.level.start };
    this.stepsLeft = this.level.budget;
    this.prevDist = null;
    this.windTaken = false;
    this.message = null;
    this.boatTargetWorld.copy(this.gridToLocal(this.boatPos));
    this.rebuildProps();
    this.highlightAdjacent();
    playSfx('remove');
    this.renderHud();
  }

  private rebuildProps(): void {
    clearGroup(this.propsGroup);
    for (const r of this.level.rocks) {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.92, 0), toonMat(0x6c6589));
      rock.position.copy(this.gridToLocal(r)).add(new THREE.Vector3(0, 0.25, 0));
      rock.scale.set(1.05, 0.72, 0.98);
      rock.castShadow = true;
      addInkOutline(rock, 1.04);
      this.propsGroup.add(rock);
    }
    if (this.level.landmarkPos && this.level.clue.kind === 'landmark') {
      const lm = this.level.clue.landmark;
      const islet = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.15, 0.45, 9), toonMat(0xfde7b0));
      islet.position.copy(this.gridToLocal(this.level.landmarkPos));
      const badge = createSignSprite(lm.emoji, { bg: '#ffffff', width: 128, height: 128, shape: 'circle', fontSize: 72, worldWidth: 1.55 });
      badge.position.copy(islet.position).add(new THREE.Vector3(0, 1.45, 0));
      this.propsGroup.add(islet, badge);
    }
    if (this.level.windPickup && !this.windTaken) {
      const wind = new THREE.Sprite(new THREE.SpriteMaterial({
        map: createCanvasBadgeTexture('💨+2', { bg: '#bdeff7', fg: '#0e7490', width: 160, height: 84, fontSize: 42 }),
        transparent: true,
      }));
      wind.scale.set(1.5, 0.78, 1);
      wind.position.copy(this.gridToLocal(this.level.windPickup)).add(new THREE.Vector3(0, 1.1, 0));
      wind.userData.isWind = true;
      this.propsGroup.add(wind);
    }
  }

  private highlightAdjacent(): void {
    for (const [key, tile] of this.tileMeshes.entries()) {
      const [gx, gy] = key.split(',').map(Number);
      const isHere = gx === this.boatPos.x && gy === this.boatPos.y;
      const isAdj = Math.abs(gx - this.boatPos.x) + Math.abs(gy - this.boatPos.y) === 1;
      const isRock = this.level.rocks.some((r) => r.x === gx && r.y === gy);
      const mat = tile.material as THREE.MeshToonMaterial;
      if (isRock) {
        mat.color.setHex(0x4a4570);
        mat.opacity = 0.88;
      } else if (isHere) {
        mat.color.setHex(0xffd23f);
        mat.opacity = 0.96;
      } else if (isAdj) {
        mat.color.setHex(0x5eead4);
        mat.opacity = 0.94;
      } else {
        mat.color.setHex(0x1db1d8);
        mat.opacity = 0.82;
      }
    }
  }

  private sail(dir: Dir): void {
    if (this.done) return;
    if (this.stepsLeft <= 0) {
      this.message = '¡Sin viento! Prueba a cavar o reinicia el mapa.';
      this.renderHud();
      return;
    }
    const res = step(this.level, this.boatPos, dir);
    if (res.blocked) {
      playSfx('oops');
      this.message = '🪨 ¡Hay una roca o el borde del mapa ahí!';
      this.renderHud();
      return;
    }
    this.boatPos = res.pos;
    this.stepsLeft -= 1;
    this.boatTargetWorld.copy(this.gridToLocal(this.boatPos));
    playSfx('step');
    speakEnglish(DIR_NAMES[dir].en, { mode: 'event', coalesceKey: 'compass-dir' });

    if (
      this.level.windPickup
      && !this.windTaken
      && this.boatPos.x === this.level.windPickup.x
      && this.boatPos.y === this.level.windPickup.y
    ) {
      this.windTaken = true;
      this.stepsLeft += 2;
      playSfx('surprise');
      this.message = '💨 ¡Viento a favor! +2 pasos.';
      this.rebuildProps();
    } else {
      this.message = null;
    }
    this.highlightAdjacent();
    this.renderHud();
  }

  private dig(): void {
    if (this.done || !this.ctx) return;
    const dist = distance(this.boatPos, this.level.target);
    if (dist === 0) {
      playSfx('levelUp');
      const treasure = this.roundTreasures[this.index] ?? TREASURES[this.index % TREASURES.length];
      this.earned.push(treasure);
      awardStationReward(this.ctx, (p) => {
        p.compass.found += 1;
        if (!p.compass.treasures.includes(treasure)) p.compass.treasures.push(treasure);
      });
      this.index += 1;
      if (this.index >= VOYAGE_LENGTH) {
        this.done = true;
        finishStationRound(this.ctx);
      } else {
        this.startLevel();
        this.message = `🎉 ¡Encontraste ${treasure}! Siguiente mapa.`;
      }
    } else {
      this.mistakes += 1;
      playSfx('oops');
      const junk = pick(this.rng, JUNK);
      const temp = temperature(dist);
      const trend = temperatureTrend(this.prevDist, dist);
      this.prevDist = dist;
      const advice = diagnoseDigMistake(this.boatPos, this.level.target, junk.en, TEMPERATURE_TEXT[temp].en, trend?.en ?? null);
      this.message = `${junk.emoji} ¡${junk.es}! ${TEMPERATURE_TEXT[temp].es}${trend ? ` ${trend.es}` : ''}`;
      speakEnglish(this.mistakes >= 2 ? advice.hint : (advice.first ?? junk.en), { mode: 'event', role: 'event' });
    }
    this.renderHud();
  }

  private renderHud(): void {
    if (!this.ctx || !this.active) return;
    const ctx = this.ctx;
    if (this.done) {
      renderStationHud(ctx.hudRoot, {
        title: '🧭 Bahía de la Brújula',
        noun: 'Tesoro',
        stationId: this.id,
        earned: this.earned,
        index: VOYAGE_LENGTH,
        total: VOYAGE_LENGTH,
        onExit: () => ctx.exitStation(),
        endCard: {
          title: '🏆 ¡Viaje completado!',
          art: h('p', { class: 'big-emoji' }, this.earned.join(' ')),
          body: `¡Has encontrado ${VOYAGE_LENGTH} tesoros en la bahía!`,
          againLabel: 'Nuevo viaje',
          againVoice: 'New voyage',
          onAgain: () => {
            this.index = 0;
            this.done = false;
            this.earned = [];
            this.roundTreasures = shuffle(this.rng, TREASURES).slice(0, VOYAGE_LENGTH);
            this.startLevel();
          },
          onBreakChange: () => this.renderHud(),
        },
      });
      return;
    }

    renderStationHud(ctx.hudRoot, {
      title: '🧭 Bahía de la Brújula',
      noun: 'Tesoro',
      stationId: this.id,
      earned: this.earned,
      index: this.index,
      total: VOYAGE_LENGTH,
      bubble: {
        emoji: '🗺️',
        name: 'Mapa del tesoro',
        text: clueText(this.level.clue, 'es'),
        englishText: clueText(this.level.clue, 'en'),
        extra: h('p', { class: 'st-hud__chip' }, `⛵ (${this.boatPos.x}, ${this.boatPos.y}) · 💨 ${this.stepsLeft} pasos`),
      },
      message: this.message,
      actions: [
        Button('⬆️ N', { variant: 'ghost', onClick: () => this.sail('N') }),
        Button('⬅️ O', { variant: 'ghost', onClick: () => this.sail('W') }),
        Button('⬇️ S', { variant: 'ghost', onClick: () => this.sail('S') }),
        Button('➡️ E', { variant: 'ghost', onClick: () => this.sail('E') }),
        Button('⚓ Volver al puerto', { variant: 'ghost', onClick: () => this.restart() }),
        Button('⛏️ ¡Cavar aquí!', { variant: 'primary', large: true, onClick: () => this.dig() }),
      ],
      onExit: () => ctx.exitStation(),
    });
  }

  onPointerMove(raycaster: THREE.Raycaster): string | null {
    const hits = raycaster.intersectObjects([...this.tileMeshes.values()], false);
    if (hits.length === 0) return null;
    const gx = Number(hits[0].object.userData.gridX);
    const gy = Number(hits[0].object.userData.gridY);
    if (gx === this.boatPos.x && gy === this.boatPos.y) return '⛏️ Cavar aquí';
    const d = Math.abs(gx - this.boatPos.x) + Math.abs(gy - this.boatPos.y);
    return d === 1 ? `⛵ Navegar a (${gx}, ${gy})` : `(${gx}, ${gy})`;
  }

  onPointerClick(raycaster: THREE.Raycaster): boolean {
    const hits = raycaster.intersectObjects([...this.tileMeshes.values()], false);
    if (hits.length === 0) return false;
    const gx = Number(hits[0].object.userData.gridX);
    const gy = Number(hits[0].object.userData.gridY);
    const dx = gx - this.boatPos.x;
    const dy = gy - this.boatPos.y;
    if (dx === 0 && dy === 0) {
      this.dig();
      return true;
    }
    if (Math.abs(dx) + Math.abs(dy) === 1) {
      this.sail(dx === 1 ? 'E' : dx === -1 ? 'W' : dy === 1 ? 'N' : 'S');
      return true;
    }
    return false;
  }

  onKeyDown(e: KeyboardEvent): boolean {
    if (e.code === 'ArrowUp' || e.code === 'KeyW') { this.sail('N'); return true; }
    if (e.code === 'ArrowDown' || e.code === 'KeyS') { this.sail('S'); return true; }
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') { this.sail('W'); return true; }
    if (e.code === 'ArrowRight' || e.code === 'KeyD') { this.sail('E'); return true; }
    if (e.code === 'Space' || e.code === 'Enter') { this.dig(); return true; }
    return false;
  }

  update(dt: number): void {
    this.animTime += dt;
    this.boatWorldPos.lerp(this.boatTargetWorld, 1 - Math.exp(-8 * dt));
    this.boatGroup.position.set(
      this.boatWorldPos.x,
      this.boatWorldPos.y + Math.sin(this.animTime * 3) * 0.08,
      this.boatWorldPos.z,
    );
    this.boatGroup.rotation.z = Math.sin(this.animTime * 2.2) * 0.06;
  }
}
