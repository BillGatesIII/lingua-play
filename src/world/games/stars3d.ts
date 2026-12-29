import * as THREE from 'three';
import {
  coordLabel,
  evaluateStars,
  generateStarPuzzle,
  isFixedStar,
  pointKey,
  STAR_BADGES,
  STAR_GRID_SIZE,
  STARS_LENGTH,
  starsMistake,
  toggleStarSelection,
  type StarPoint,
  type StarPuzzle,
} from '../../games/stars/logic';
import { diagnoseStarsMistake } from '../../shared/coach';
import { mulberry32, shuffle } from '../../shared/rng';
import { playNote, playSfx } from '../../shared/sfx';
import { speakEnglish } from '../../shared/voice';
import { Button } from '../../ui/components';
import { h } from '../../ui/dom';
import { LANDMARK_PADS, type CollisionWorld } from '../engine/terrain';
import { addInkOutline, createSignSprite, INK_COLOR, toonMat } from '../engine/toonMaterials';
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

export class StarsStation3D implements WorldGameStation {
  readonly id = 'stars' as const;
  readonly title = 'Observatorio Estelar';
  readonly emoji = '🔭';
  readonly position: THREE.Vector3;
  readonly interactRadius = 8.0;
  readonly cameraPos: THREE.Vector3;
  readonly cameraLookAt: THREE.Vector3;
  readonly group = new THREE.Group();

  private readonly rng = mulberry32(makeStationSeed(0x88b2));
  private ctx: StationContext | null = null;
  private active = false;
  private index = 0;
  private roundBadges: string[] = [];
  private puzzle: StarPuzzle = generateStarPuzzle(this.rng, 0);
  private selected: StarPoint[] = [];
  private done = false;
  private earned: string[] = [];
  private message: string | null = null;
  private mistakes = 0;

  private readonly banner: THREE.Sprite;
  private readonly domePivot = new THREE.Group();
  private readonly skyBoardGroup = new THREE.Group();
  private readonly starNodesGroup = new THREE.Group();
  private readonly edgesGroup = new THREE.Group();
  private readonly foxGroup = new THREE.Group();
  private readonly spinningStars: THREE.Object3D[] = [];
  private celebrateTimer = 0;

  constructor(collisions: CollisionWorld) {
    const pad = LANDMARK_PADS.stars;
    this.position = new THREE.Vector3(pad.x, pad.height, pad.z);
    this.group.position.copy(this.position);
    this.cameraPos = new THREE.Vector3(pad.x + 0.35, pad.height + 5.1, pad.z + 13.8);
    this.cameraLookAt = new THREE.Vector3(pad.x + 0.35, pad.height + 3.55, pad.z - 0.5);

    // Stone observatory terrace
    const terrace = new THREE.Mesh(new THREE.CylinderGeometry(5.0, 5.4, 0.4, 18), toonMat(0x524c78));
    terrace.position.set(0, 0.2, -1.0);
    terrace.receiveShadow = true;
    addInkOutline(terrace, 1.02);
    this.group.add(terrace);

    // Indigo & gold Observatory Tower tucked behind the interactive sky frame
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.55, 3.3, 16), toonMat(0x312e81));
    tower.position.set(-2.9, 2.0, -3.2);
    tower.castShadow = true;
    addInkOutline(tower, 1.03);
    this.group.add(tower);

    this.domePivot.position.set(-2.9, 3.65, -3.2);
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(2.35, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
      toonMat(0x4338ca),
    );
    dome.castShadow = true;
    addInkOutline(dome, 1.035);
    const goldBand = new THREE.Mesh(new THREE.TorusGeometry(2.32, 0.14, 8, 20), toonMat(0xffd23f));
    goldBand.rotation.x = Math.PI / 2;
    // Protruding brass telescope barrel
    const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.34, 2.6, 10), toonMat(0xf5a800));
    scope.position.set(0.95, 1.45, 0.95);
    scope.rotation.set(0.55, 0, -0.65);
    scope.castShadow = true;
    addInkOutline(scope, 1.06);
    this.domePivot.add(dome, goldBand, scope);
    this.group.add(this.domePivot);

    this.banner = createSignSprite('🔭 Observatorio Estelar', {
      bg: '#312e81',
      fg: '#ffd23f',
      border: '#ffd23f',
      width: 360,
      height: 80,
      fontSize: 32,
      worldWidth: 4.8,
    });
    this.banner.position.set(0, 6.7, -1.8);
    this.group.add(this.banner);

    // Interactive Midnight-Sky Starfield Frame framed cleanly below the floating HUD bubble!
    this.skyBoardGroup.position.set(0.55, 2.55, -0.45);
    const outerFrame = new THREE.Mesh(new THREE.BoxGeometry(4.85, 4.55, 0.28), toonMat(0xf5a800));
    outerFrame.castShadow = true;
    addInkOutline(outerFrame, 1.03);
    const backdrop = new THREE.Mesh(
      new THREE.BoxGeometry(4.42, 4.12, 0.32),
      toonMat(0x141236, { emissive: 0x1e1b4b, emissiveIntensity: 0.45 }),
    );
    const standL = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.9, 8), toonMat(0x8d5b34));
    standL.position.set(-1.65, -2.5, -0.2);
    const standR = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.9, 8), toonMat(0x8d5b34));
    standR.position.set(1.65, -2.5, -0.2);
    this.skyBoardGroup.add(outerFrame, backdrop, standL, standR, this.edgesGroup, this.starNodesGroup);

    // Coordinate border labels (A–E bottom rim, 1–5 left rim) so 3D coach hints are never covered by the HUD bubble
    const cols = ['A', 'B', 'C', 'D', 'E'];
    for (let i = 0; i < STAR_GRID_SIZE; i++) {
      const colPos = this.gridToLocal({ x: i, y: 0 });
      const colLbl = createSignSprite(cols[i], {
        bg: '#1e1b4b',
        fg: '#ffd23f',
        border: '#ffd23f',
        width: 72,
        height: 72,
        fontSize: 42,
        worldWidth: 0.44,
      });
      colLbl.position.set(colPos.x * 0.92, -1.92, 1.35);
      this.skyBoardGroup.add(colLbl);

      const rowPos = this.gridToLocal({ x: 0, y: i });
      const rowLbl = createSignSprite(String(i + 1), {
        bg: '#1e1b4b',
        fg: '#ffd23f',
        border: '#ffd23f',
        width: 72,
        height: 72,
        fontSize: 42,
        worldWidth: 0.44,
      });
      rowLbl.position.set(-2.54, rowPos.y, 0.22);
      this.skyBoardGroup.add(rowLbl);
    }

    this.group.add(this.skyBoardGroup);

    // Sculpted 3D Astronomer Fox "Luna" standing on the left
    this.buildFox();
    this.foxGroup.position.set(-3.3, 0.4, 0.85);
    this.foxGroup.rotation.y = 0.55;
    this.group.add(this.foxGroup);

    collisions.addCircle(pad.x, pad.z - 1.4, 3.1);
  }

  private buildFox(): void {
    const coat = toonMat(0xf58220);
    const cream = toonMat(0xfffaf0);
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.38, 0.46, 6, 10), coat);
    body.position.y = 0.72;
    body.castShadow = true;
    addInkOutline(body, 1.05);
    const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.09, 6, 14), toonMat(0x5b3df5));
    scarf.rotation.x = Math.PI / 2;
    scarf.position.y = 1.08;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.44, 12, 10), coat);
    head.position.y = 1.48;
    head.castShadow = true;
    addInkOutline(head, 1.05);
    const snout = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.34, 8), cream);
    snout.rotation.x = Math.PI / 2;
    snout.position.set(0, 1.38, 0.44);
    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.38, 6), coat);
      ear.position.set(side * 0.28, 1.9, 0);
      ear.rotation.z = -side * 0.22;
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 6), toonMat(INK_COLOR));
      eye.position.set(side * 0.16, 1.54, 0.38);
      this.foxGroup.add(ear, eye);
    }
    this.foxGroup.add(body, scarf, head, snout);
  }

  private gridToLocal(pt: StarPoint): THREE.Vector3 {
    const spacing = 0.84;
    return new THREE.Vector3(
      (pt.x - (STAR_GRID_SIZE - 1) / 2) * spacing,
      ((STAR_GRID_SIZE - 1) / 2 - pt.y) * spacing,
      0.24,
    );
  }

  enter(ctx: StationContext): void {
    this.ctx = ctx;
    this.active = true;
    this.banner.visible = false;
    this.index = 0;
    this.done = false;
    this.earned = [];
    this.roundBadges = shuffle(this.rng, STAR_BADGES).slice(0, STARS_LENGTH);
    this.startPuzzle();
  }

  exit(): void {
    this.active = false;
    this.banner.visible = true;
    this.celebrateTimer = 0;
    this.ctx = null;
  }

  private startPuzzle(initialMessage: string | null = null): void {
    this.puzzle = generateStarPuzzle(this.rng, this.index);
    this.selected = [];
    this.mistakes = 0;
    this.message = initialMessage;
    this.rebuildSky();
    speakEnglish(this.puzzle.instruction.en, { mode: 'event', role: 'event' });
    this.renderHud();
  }

  private rebuildSky(): void {
    clearGroup(this.starNodesGroup);
    clearGroup(this.edgesGroup);
    this.spinningStars.length = 0;

    const fixedSet = new Set(this.puzzle.fixedStars.map(pointKey));
    const selSet = new Set(this.selected.map(pointKey));
    const litSet = new Set([...fixedSet, ...selSet]);

    // Glowing cyan symmetry mirror axis beam positioned from puzzle.axis.index
    if (this.puzzle.axis) {
      const len = 3.85;
      const offset = (this.puzzle.axis.index - (STAR_GRID_SIZE - 1) / 2) * 0.84;
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.042, 0.042, len, 8),
        toonMat(0x38bdf8, { emissive: 0x38bdf8, emissiveIntensity: 0.9 }),
      );
      if (this.puzzle.axis.kind === 'horizontal') {
        beam.rotation.z = Math.PI / 2;
        beam.position.set(0, -offset, 0.2);
      } else {
        beam.position.set(offset, 0, 0.2);
      }
      this.edgesGroup.add(beam);
    }

    // Golden 3D constellation edges where both endpoints are lit
    for (const [a, b] of this.puzzle.edges) {
      if (!litSet.has(pointKey(a)) || !litSet.has(pointKey(b))) continue;
      const pa = this.gridToLocal(a);
      const pb = this.gridToLocal(b);
      const mid = pa.clone().add(pb).multiplyScalar(0.5);
      const dist = pa.distanceTo(pb);
      const bar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.055, dist, 6),
        toonMat(0xffd23f, { emissive: 0xffd23f, emissiveIntensity: 0.85 }),
      );
      bar.position.copy(mid);
      bar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), pb.clone().sub(pa).normalize());
      this.edgesGroup.add(bar);
    }

    // 25 star sockets
    for (let y = 0; y < STAR_GRID_SIZE; y++) {
      for (let x = 0; x < STAR_GRID_SIZE; x++) {
        const pt = { x, y };
        const key = pointKey(pt);
        const fixed = fixedSet.has(key);
        const picked = selSet.has(key);
        const pos = this.gridToLocal(pt);

        const node = new THREE.Group();
        node.position.copy(pos);

        if (fixed || picked) {
          const star = new THREE.Mesh(
            new THREE.OctahedronGeometry(fixed ? 0.27 : 0.3, 0),
            toonMat(fixed ? 0xffd23f : 0x7dd3fc, {
              emissive: fixed ? 0xffb703 : 0x38bdf8,
              emissiveIntensity: 0.85,
            }),
          );
          addInkOutline(star, 1.09);
          node.add(star);
          this.spinningStars.push(star);
        } else {
          const dot = new THREE.Mesh(
            new THREE.SphereGeometry(0.14, 10, 10),
            toonMat(0x6366f1, { emissive: 0x818cf8, emissiveIntensity: 0.45 }),
          );
          node.add(dot);
        }

        // Generous invisible hitbox for effortless hovering/clicking
        const hit = new THREE.Mesh(
          new THREE.SphereGeometry(0.38, 8, 8),
          new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
        );
        node.add(hit);
        node.userData.starPoint = pt;
        this.starNodesGroup.add(node);
      }
    }
  }

  private tapStar(pt: StarPoint): void {
    if (this.done || !this.ctx || isFixedStar(this.puzzle, pt)) return;
    const wasSelected = this.selected.some((p) => p.x === pt.x && p.y === pt.y);
    this.selected = toggleStarSelection(this.puzzle, this.selected, pt);
    if (wasSelected) {
      playSfx('remove');
    } else {
      playNote(523.25 + (pt.x + pt.y) * 55, 0.2, 'sine');
    }
    this.message = null;
    this.rebuildSky();
    this.renderHud();
  }

  private check(): void {
    if (this.done || !this.ctx) return;
    const res = evaluateStars(this.puzzle, this.selected);
    if (res.solved) {
      playSfx('levelUp');
      this.celebrateTimer = 1.2;
      const badge = this.roundBadges[this.index] ?? STAR_BADGES[this.index % STAR_BADGES.length];
      this.earned.push(badge);
      awardStationReward(this.ctx, (p) => {
        p.stars.charted += 1;
        if (!p.stars.badges.includes(badge)) p.stars.badges.push(badge);
      });
      this.index += 1;
      if (this.index >= STARS_LENGTH) {
        this.done = true;
        finishStationRound(this.ctx);
        this.renderHud();
      } else {
        const solvedName = this.puzzle.name.es;
        this.startPuzzle(`✨ ¡${solvedName} brilla! Ganaste ${badge}.`);
      }
      return;
    }

    this.mistakes += 1;
    playSfx('oops');
    const fb = starsMistake(this.rng, Boolean(this.puzzle.axis));
    const advice = diagnoseStarsMistake(this.puzzle, this.selected);
    this.message = fb.es;
    speakEnglish(this.mistakes >= 2 && advice ? advice.hint : fb.en, { mode: 'event', role: 'event' });
    this.renderHud();
  }

  private renderHud(): void {
    if (!this.ctx || !this.active) return;
    const ctx = this.ctx;
    if (this.done) {
      renderStationHud(ctx.hudRoot, {
        stationId: this.id,
        earned: this.earned,
        title: '🔭 Observatorio Estelar',
        noun: 'Constelación',
        index: STARS_LENGTH,
        total: STARS_LENGTH,
        onExit: () => ctx.exitStation(),
        endCard: {
          title: '🌌 ¡Cielo estrellado completo!',
          art: h('p', { class: 'big-emoji' }, this.earned.join(' ')),
          body: `¡Iluminaste las ${STARS_LENGTH} constelaciones con Luna!`,
          againLabel: 'Mirar el cielo otra vez',
          againVoice: 'Play again',
          onAgain: () => {
            this.index = 0;
            this.done = false;
            this.earned = [];
            this.roundBadges = shuffle(this.rng, STAR_BADGES).slice(0, STARS_LENGTH);
            this.startPuzzle();
          },
          onBreakChange: () => this.renderHud(),
        },
      });
      return;
    }

    const needed = this.puzzle.targetStars.length;
    const pickedLabels = this.selected.map(coordLabel).join(', ');
    const chip = pickedLabels
      ? `🌟 ${this.puzzle.name.es}: ${pickedLabels} (${this.selected.length}/${needed})`
      : `✨ ${this.puzzle.name.es}: toca ${needed} ${needed === 1 ? 'estrella' : 'estrellas'} en el mapa`;

    renderStationHud(ctx.hudRoot, {
      stationId: this.id,
      earned: this.earned,
      title: '🔭 Observatorio Estelar',
      noun: 'Constelación',
      index: this.index,
      total: STARS_LENGTH,
      bubble: {
        emoji: '🦊',
        name: 'Luna la astrónoma',
        englishName: 'Luna the astronomer',
        text: this.puzzle.instruction.es,
        englishText: this.puzzle.instruction.en,
        extra: h('p', { class: 'st-hud__chip' }, chip),
      },
      message: this.message,
      actions: [
        Button('🧹 Borrar', {
          variant: 'ghost',
          disabled: this.selected.length === 0,
          onClick: () => {
            this.selected = [];
            this.message = null;
            playSfx('remove');
            this.rebuildSky();
            this.renderHud();
          },
        }),
        Button('✨ Iluminar', {
          variant: 'primary',
          large: true,
          disabled: this.selected.length === 0,
          onClick: () => this.check(),
        }),
      ],
      onExit: () => ctx.exitStation(),
    });
  }

  getPointerCursor(raycaster: THREE.Raycaster): string | null {
    if (this.done) return null;
    const hits = raycaster.intersectObjects(this.starNodesGroup.children, true);
    if (hits.length === 0) return null;
    const pt = pickUserData<StarPoint>(hits[0].object, 'starPoint');
    if (!pt) return null;
    return isFixedStar(this.puzzle, pt) ? 'default' : 'pointer';
  }

  onPointerMove(raycaster: THREE.Raycaster): string | null {
    if (this.done) return null;
    const hits = raycaster.intersectObjects(this.starNodesGroup.children, true);
    if (hits.length === 0) return null;
    const pt = pickUserData<StarPoint>(hits[0].object, 'starPoint');
    if (!pt) return null;
    return isFixedStar(this.puzzle, pt) ? `⭐ Estrella fija (${coordLabel(pt)})` : `✨ Estrella ${coordLabel(pt)}`;
  }

  onPointerClick(raycaster: THREE.Raycaster): boolean {
    if (this.done) return false;
    const hits = raycaster.intersectObjects(this.starNodesGroup.children, true);
    if (hits.length === 0) return false;
    const pt = pickUserData<StarPoint>(hits[0].object, 'starPoint');
    if (!pt || isFixedStar(this.puzzle, pt)) return false;
    this.tapStar(pt);
    return true;
  }

  update(dt: number, elapsed: number, reducedMotion = false): void {
    if (this.celebrateTimer > 0) this.celebrateTimer = Math.max(0, this.celebrateTimer - dt);
    if (reducedMotion) {
      this.foxGroup.position.y = 0.4;
      return;
    }
    this.domePivot.rotation.y = Math.sin(elapsed * 0.35) * 0.55;
    for (let i = 0; i < this.spinningStars.length; i++) {
      this.spinningStars[i].rotation.y = elapsed * 2.2 + i;
      this.spinningStars[i].rotation.x = Math.sin(elapsed * 1.6 + i) * 0.35;
    }
    const hop = this.celebrateTimer > 0 ? Math.abs(Math.sin(elapsed * 12)) * 0.45 : Math.sin(elapsed * 2.1) * 0.05;
    this.foxGroup.position.y = 0.4 + hop;
  }
}
