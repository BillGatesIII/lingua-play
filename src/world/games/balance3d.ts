import * as THREE from 'three';
import {
  BALANCE_BADGES,
  BALANCE_LENGTH,
  balanceDiff,
  balanceMistake,
  beamTiltNormalized,
  generateBalance,
  isBalanced,
  sumWeights,
  WEIGHT_DENOMS,
  type BalancePuzzle,
  type WeightDenom,
} from '../../games/balance/logic';
import { diagnoseBalanceMistake } from '../../shared/coach';
import { mulberry32, shuffle } from '../../shared/rng';
import { playSfx } from '../../shared/sfx';
import { speakEnglish } from '../../shared/voice';
import { Button } from '../../ui/components';
import { h } from '../../ui/dom';
import { LANDMARK_PADS, type CollisionWorld } from '../engine/terrain';
import { addInkOutline, createBlobShadow, createSignSprite, INK_COLOR, toonMat } from '../engine/toonMaterials';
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

export class BalanceStation3D implements WorldGameStation {
  readonly id = 'balance' as const;
  readonly title = 'Taller de Balanzas';
  readonly emoji = '⚖️';
  readonly position: THREE.Vector3;
  readonly interactRadius = 8.0;
  readonly cameraPos: THREE.Vector3;
  readonly cameraLookAt: THREE.Vector3;
  readonly group = new THREE.Group();

  private readonly rng = mulberry32(makeStationSeed(0x63e1));
  private ctx: StationContext | null = null;
  private active = false;
  private index = 0;
  private roundBadges: string[] = [];
  private puzzle: BalancePuzzle = generateBalance(this.rng, 0);
  private weights: WeightDenom[] = [];
  private done = false;
  private earned: string[] = [];
  private message: string | null = null;
  private mistakes = 0;

  private readonly banner: THREE.Sprite;
  private readonly beamPivot = new THREE.Group();
  private readonly leftPanPivot = new THREE.Group();
  private readonly rightPanPivot = new THREE.Group();
  private readonly leftCargoGroup = new THREE.Group();
  private readonly rightWeightsGroup = new THREE.Group();
  private readonly pointerMat = toonMat(0xff6b6b);
  private readonly clueBoardGroup = new THREE.Group();
  private readonly weightBins = new Map<WeightDenom, THREE.Group>();
  private readonly weightBinGroups: THREE.Group[] = [];
  private readonly beaverGroup = new THREE.Group();

  private currentTilt = 0;
  private tiltVelocity = 0;
  private celebrateTimer = 0;

  constructor(collisions: CollisionWorld) {
    const pad = LANDMARK_PADS.balance;
    this.position = new THREE.Vector3(pad.x, pad.height, pad.z);
    this.group.position.copy(this.position);
    this.cameraPos = new THREE.Vector3(pad.x, pad.height + 5.5, pad.z + 13.4);
    this.cameraLookAt = new THREE.Vector3(pad.x, pad.height + 2.85, pad.z - 0.5);

    // Timber workshop floor & backdrop frame
    const deck = new THREE.Mesh(new THREE.BoxGeometry(10.2, 0.35, 6.2), toonMat(0xd4a373));
    deck.position.set(0, 0.17, -0.4);
    deck.receiveShadow = true;
    this.group.add(deck);

    // Workshop timber A-frame arch behind the scale
    for (const side of [-4.6, 4.6]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.38, 4.8, 0.38), toonMat(0x8d5b34));
      post.position.set(side, 2.5, -2.5);
      post.castShadow = true;
      this.group.add(post);
    }
    const crossBeam = new THREE.Mesh(new THREE.BoxGeometry(9.8, 0.42, 0.5), toonMat(0x9a6539));
    crossBeam.position.set(0, 4.8, -2.5);
    crossBeam.castShadow = true;
    this.group.add(crossBeam);

    this.banner = createSignSprite('⚖️ Taller de Balanzas', {
      bg: '#ffd23f',
      fg: '#1f1b3d',
      border: '#1f1b3d',
      width: 340,
      height: 80,
      fontSize: 34,
      worldWidth: 4.6,
    });
    this.banner.position.set(0, 5.7, -2.3);
    this.group.add(this.banner);

    // Giant 3D Balance Scale Stand (framed cleanly below the floating HUD bubble!)
    const base = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.42, 1.8), toonMat(0x8d5b34));
    base.position.set(0, 0.55, -0.9);
    base.castShadow = true;
    addInkOutline(base, 1.04);
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.34, 2.55, 10), toonMat(0xb87d4b));
    pillar.position.set(0, 1.9, -0.9);
    pillar.castShadow = true;
    addInkOutline(pillar, 1.05);
    const hub = new THREE.Mesh(new THREE.SphereGeometry(0.34, 12, 10), toonMat(0xffd23f));
    hub.position.set(0, 3.12, -0.9);
    addInkOutline(hub, 1.06);
    this.group.add(base, pillar, hub);

    // Pivoting golden balance beam
    this.beamPivot.position.set(0, 3.12, -0.9);
    const beam = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.28, 0.34), toonMat(0xf5a800));
    beam.castShadow = true;
    addInkOutline(beam, 1.04);
    const pointer = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.56, 6), this.pointerMat);
    pointer.position.set(0, 0.42, 0);
    addInkOutline(pointer, 1.07);
    this.beamPivot.add(beam, pointer);

    // Hanging left & right pans (counter-rotated each frame so pans stay level!)
    this.leftPanPivot.position.set(-2.95, 0, 0);
    this.rightPanPivot.position.set(2.95, 0, 0);
    for (const [panPivot, color] of [[this.leftPanPivot, 0xffd23f], [this.rightPanPivot, 0xffe066]] as const) {
      for (const cx of [-0.65, 0.65]) {
        const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.55, 6), toonMat(0x5d577e));
        chain.position.set(cx * 0.6, -0.78, 0);
        chain.rotation.z = cx > 0 ? 0.22 : -0.22;
        panPivot.add(chain);
      }
      const dish = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 0.85, 0.24, 14), toonMat(color));
      dish.position.y = -1.55;
      dish.castShadow = true;
      dish.receiveShadow = true;
      addInkOutline(dish, 1.05);
      panPivot.add(dish);
    }
    this.leftCargoGroup.position.y = -1.42;
    this.rightWeightsGroup.position.y = -1.42;
    this.leftPanPivot.add(this.leftCargoGroup);
    this.rightPanPivot.add(this.rightWeightsGroup);
    this.beamPivot.add(this.leftPanPivot, this.rightPanPivot);
    this.group.add(this.beamPivot);

    // Clue plaque floating right beside the workshop arch when active
    this.clueBoardGroup.position.set(0, 4.15, -1.6);
    this.group.add(this.clueBoardGroup);

    // Sculpted 3D Beaver Engineer "Tito" standing proudly to the left
    this.buildBeaver();
    this.beaverGroup.position.set(-4.35, 0.35, 0.55);
    this.beaverGroup.rotation.y = 0.45;
    this.group.add(this.beaverGroup);

    // 4 Clickable 3D Brass Weights lined up on the front workbench
    WEIGHT_DENOMS.forEach((denom, idx) => {
      const g = new THREE.Group();
      const x = (idx - 1.5) * 2.05;
      g.position.set(x, 0.35, 2.05);
      g.add(createBlobShadow(0.75));
      const radius = 0.34 + idx * 0.085;
      const height = 0.48 + idx * 0.12;
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.85, radius, height, 12), toonMat(0xf5a800));
      cyl.position.y = height / 2;
      cyl.castShadow = true;
      addInkOutline(cyl, 1.06);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), toonMat(0xffd23f));
      knob.position.y = height + 0.1;
      const tag = createSignSprite(`+${denom} kg`, {
        bg: '#fffaf0',
        fg: '#1f1b3d',
        width: 150,
        height: 58,
        fontSize: 30,
        worldWidth: 1.3,
      });
      tag.position.set(0, height + 0.65, 0);
      g.add(cyl, knob, tag);
      g.userData.weightDenom = denom;
      this.weightBins.set(denom, g);
      this.weightBinGroups.push(g);
      this.group.add(g);
    });

    collisions.addCircle(pad.x, pad.z - 0.9, 2.6);
  }

  private buildBeaver(): void {
    const furMat = toonMat(0x9a6539);
    const bellyMat = toonMat(0xe6c39c);
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.45, 0.5, 8, 10), furMat);
    body.position.y = 0.78;
    body.castShadow = true;
    addInkOutline(body, 1.05);
    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), bellyMat);
    belly.position.set(0, 0.72, 0.28);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.46, 12, 10), furMat);
    head.position.y = 1.52;
    head.castShadow = true;
    addInkOutline(head, 1.05);
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.48, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), toonMat(0xffd23f));
    helmet.position.y = 1.62;
    addInkOutline(helmet, 1.06);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.12, 0.78), toonMat(0x5c391d));
    tail.position.set(0, 0.35, -0.55);
    tail.rotation.x = -0.35;
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 6), toonMat(INK_COLOR));
      eye.position.set(side * 0.15, 1.56, 0.4);
      const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.05), toonMat(0xffffff));
      tooth.position.set(side * 0.055, 1.32, 0.44);
      this.beaverGroup.add(eye, tooth);
    }
    this.beaverGroup.add(body, belly, head, helmet, tail);
  }

  enter(ctx: StationContext): void {
    this.ctx = ctx;
    this.active = true;
    this.banner.visible = false;
    this.index = 0;
    this.done = false;
    this.earned = [];
    this.roundBadges = shuffle(this.rng, BALANCE_BADGES).slice(0, BALANCE_LENGTH);
    this.startPuzzle();
  }

  exit(): void {
    this.active = false;
    this.banner.visible = true;
    this.celebrateTimer = 0;
    this.tiltVelocity = 0;
    this.ctx = null;
  }

  private startPuzzle(initialMessage: string | null = null): void {
    this.puzzle = generateBalance(this.rng, this.index);
    this.weights = [];
    this.mistakes = 0;
    this.message = initialMessage;
    this.rebuildScaleVisuals();
    speakEnglish(this.puzzle.instruction.en, { mode: 'event', role: 'event' });
    this.renderHud();
  }

  private rebuildScaleVisuals(): void {
    clearGroup(this.leftCargoGroup);
    clearGroup(this.rightWeightsGroup);
    clearGroup(this.clueBoardGroup);

    // Clue banner in 3D when visual algebra clue exists
    if (this.puzzle.clue) {
      const clueSprite = createSignSprite(`💡 ${this.puzzle.clue.es}`, {
        bg: '#fff9db',
        fg: '#1f1b3d',
        border: '#1f1b3d',
        width: 460,
        height: 76,
        fontSize: 30,
        worldWidth: 5.0,
      });
      this.clueBoardGroup.add(clueSprite);
    }

    // Left pan cargo blocks + single crisp combined label so items never overlap
    const itemColors = [0xff6b6b, 0x5b3df5, 0x2ec4b6];
    let maxStack = 1;
    this.puzzle.leftItems.forEach((item, idx) => {
      if (item.count > maxStack) maxStack = item.count;
      const x = this.puzzle.leftItems.length === 1 ? 0 : (idx - 0.5) * 0.85;
      for (let c = 0; c < item.count; c++) {
        const block = new THREE.Mesh(
          item.unitWeight === null
            ? new THREE.OctahedronGeometry(0.32, 0)
            : new THREE.BoxGeometry(0.56, 0.48, 0.56),
          toonMat(item.unitWeight === null ? 0x7c5cff : itemColors[idx % itemColors.length]),
        );
        block.position.set(x, 0.28 + c * 0.46, 0);
        block.castShadow = true;
        addInkOutline(block, 1.07);
        this.leftCargoGroup.add(block);
      }
    });
    const combinedLeftTxt = this.puzzle.leftItems
      .map((item) => `${item.emoji.repeat(item.count)} ${item.unitWeight !== null ? (item.count > 1 ? `(${item.unitWeight}kg)` : `${item.unitWeight}kg`) : '?'}`)
      .join(' + ');
    const leftLbl = createSignSprite(combinedLeftTxt, {
      bg: '#ffffff',
      fg: '#1f1b3d',
      width: 310,
      height: 64,
      fontSize: 28,
      worldWidth: 2.55,
    });
    leftLbl.position.set(0, 0.55 + maxStack * 0.48, 0.55);
    this.leftCargoGroup.add(leftLbl);

    // Right pan fixed counterweight stone (if any)
    const hasStone = this.puzzle.rightFixedTotal > 0;
    if (hasStone) {
      const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.36, 0), toonMat(0x8d82a8));
      stone.position.set(-0.58, 0.3, 0);
      stone.castShadow = true;
      addInkOutline(stone, 1.06);
      const stoneLbl = createSignSprite(`🪨 ${this.puzzle.rightFixedTotal} kg`, {
        bg: '#e2e8f0',
        fg: '#1f1b3d',
        width: 160,
        height: 56,
        fontSize: 28,
        worldWidth: 1.35,
      });
      stoneLbl.position.set(-0.58, 1.25, 0.35);
      this.rightWeightsGroup.add(stone, stoneLbl);
    }

    // Stacked clickable brass weights on the right pan (spaced clear of the stone and each other)
    this.weights.forEach((w, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const g = new THREE.Group();
      const r = 0.18 + (w >= 10 ? 0.1 : w >= 5 ? 0.06 : w >= 2 ? 0.03 : 0);
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.85, r, 0.34, 10), toonMat(0xf5a800));
      mesh.castShadow = true;
      addInkOutline(mesh, 1.07);
      g.add(mesh);
      const wx = hasStone ? (col === 0 ? 0.08 : 0.62) : (col === 0 ? -0.32 : 0.32);
      const wz = col === 0 ? -0.14 : 0.14;
      g.position.set(wx, 0.2 + row * 0.36, wz);
      g.userData.removeIndex = idx;
      this.rightWeightsGroup.add(g);
    });

    // Floating live right total readout
    const rightSum = this.puzzle.rightFixedTotal + sumWeights(this.weights);
    const rightBadge = createSignSprite(`${rightSum} kg`, {
      bg: isBalanced(this.puzzle, this.weights) ? '#bdf5d2' : '#fffaf0',
      fg: '#1f1b3d',
      width: 160,
      height: 60,
      fontSize: 32,
      worldWidth: 1.4,
    });
    rightBadge.position.set(0.18, 1.4 + Math.ceil(this.weights.length / 2) * 0.34, 0.5);
    this.rightWeightsGroup.add(rightBadge);
  }

  private addWeight(denom: WeightDenom): void {
    if (this.done || !this.ctx || this.weights.length >= 10) return;
    this.weights = [...this.weights, denom];
    this.tiltVelocity += 1.4;
    playSfx('coin');
    speakEnglish(`${denom} ${denom === 1 ? 'kilogram' : 'kilograms'}`, { mode: 'click' });
    this.message = null;
    this.rebuildScaleVisuals();
    this.renderHud();
  }

  private removeWeight(idx: number): void {
    if (this.done || !this.ctx) return;
    this.weights = this.weights.filter((_, i) => i !== idx);
    this.tiltVelocity -= 1.2;
    playSfx('remove');
    this.message = null;
    this.rebuildScaleVisuals();
    this.renderHud();
  }

  private check(): void {
    if (this.done || !this.ctx) return;
    if (isBalanced(this.puzzle, this.weights)) {
      playSfx('levelUp');
      this.celebrateTimer = 1.2;
      const badge = this.roundBadges[this.index] ?? BALANCE_BADGES[this.index % BALANCE_BADGES.length];
      this.earned.push(badge);
      awardStationReward(this.ctx, (p) => {
        p.balance.weighed += 1;
        if (!p.balance.badges.includes(badge)) p.balance.badges.push(badge);
      });
      this.index += 1;
      if (this.index >= BALANCE_LENGTH) {
        this.done = true;
        finishStationRound(this.ctx);
        this.renderHud();
      } else {
        this.startPuzzle(`⚖️ ¡Nivelada! Ganaste ${badge}. Siguiente reto.`);
      }
      return;
    }

    this.mistakes += 1;
    const diff = balanceDiff(this.puzzle, this.weights);
    playSfx('oops');
    const fb = balanceMistake(diff, this.rng);
    const advice = diagnoseBalanceMistake(this.puzzle, this.weights);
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
        title: '⚖️ Taller de Balanzas',
        noun: 'Balanza',
        index: BALANCE_LENGTH,
        total: BALANCE_LENGTH,
        onExit: () => ctx.exitStation(),
        endCard: {
          title: '⚙️ ¡Ingeniería perfecta!',
          art: h('p', { class: 'big-emoji' }, this.earned.join(' ')),
          body: `¡Equilibraste las ${BALANCE_LENGTH} balanzas del taller de Tito!`,
          againLabel: 'Pesar de nuevo',
          againVoice: 'Play again',
          onAgain: () => {
            this.index = 0;
            this.done = false;
            this.earned = [];
            this.roundBadges = shuffle(this.rng, BALANCE_BADGES).slice(0, BALANCE_LENGTH);
            this.startPuzzle();
          },
          onBreakChange: () => this.renderHud(),
        },
      });
      return;
    }

    const totalRight = this.puzzle.rightFixedTotal + sumWeights(this.weights);
    const chip = this.puzzle.clue
      ? `💡 ${this.puzzle.clue.es} · Derecha: ${totalRight} kg`
      : `⚖️ Derecha: ${totalRight} kg (toca pesas de latón)`;

    renderStationHud(ctx.hudRoot, {
      stationId: this.id,
      earned: this.earned,
      title: '⚖️ Taller de Balanzas',
      noun: 'Balanza',
      index: this.index,
      total: BALANCE_LENGTH,
      bubble: {
        emoji: '🦫',
        name: 'Tito el castor',
        englishName: 'Tito the beaver',
        text: this.puzzle.instruction.es,
        englishText: this.puzzle.instruction.en,
        extra: h('p', { class: 'st-hud__chip' }, chip),
      },
      message: this.message,
      actions: [
        ...WEIGHT_DENOMS.map((d) => Button(`+${d} kg`, {
          variant: 'ghost',
          disabled: this.weights.length >= 10,
          onClick: () => this.addWeight(d),
        })),
        Button('🧹 Vaciar', {
          variant: 'ghost',
          disabled: this.weights.length === 0,
          onClick: () => {
            this.weights = [];
            this.message = null;
            playSfx('remove');
            this.rebuildScaleVisuals();
            this.renderHud();
          },
        }),
        Button('⚖️ Comprobar', {
          variant: 'primary',
          large: true,
          onClick: () => this.check(),
        }),
      ],
      onExit: () => ctx.exitStation(),
    });
  }

  onPointerMove(raycaster: THREE.Raycaster): string | null {
    if (this.done) return null;
    if (this.weights.length < 10) {
      const binHits = raycaster.intersectObjects(this.weightBinGroups, true);
      if (binHits.length > 0) {
        const denom = pickUserData<WeightDenom>(binHits[0].object, 'weightDenom');
        if (denom !== undefined) return `🏋️ Añadir pesa de ${denom} kg`;
      }
    }
    const panHits = raycaster.intersectObjects(this.rightWeightsGroup.children, true);
    if (panHits.length > 0) {
      const idx = pickUserData<number>(panHits[0].object, 'removeIndex');
      if (idx !== undefined && this.weights[idx] !== undefined) {
        return `↩️ Quitar pesa de ${this.weights[idx]} kg`;
      }
    }
    return null;
  }

  onPointerClick(raycaster: THREE.Raycaster): boolean {
    if (this.done) return false;
    if (this.weights.length < 10) {
      const binHits = raycaster.intersectObjects(this.weightBinGroups, true);
      if (binHits.length > 0) {
        const denom = pickUserData<WeightDenom>(binHits[0].object, 'weightDenom');
        if (denom !== undefined) {
          this.addWeight(denom);
          return true;
        }
      }
    }
    const panHits = raycaster.intersectObjects(this.rightWeightsGroup.children, true);
    if (panHits.length > 0) {
      const idx = pickUserData<number>(panHits[0].object, 'removeIndex');
      if (idx !== undefined) {
        this.removeWeight(idx);
        return true;
      }
    }
    return false;
  }

  update(dt: number, elapsed: number, reducedMotion = false): void {
    const safeDt = Math.min(dt, 0.05);
    if (this.celebrateTimer > 0) this.celebrateTimer = Math.max(0, this.celebrateTimer - safeDt);

    // Smooth spring physics for the wooden balance beam (level when idle in overworld)
    const targetTilt = this.active ? -beamTiltNormalized(this.puzzle, this.weights) * 0.28 : 0;
    if (reducedMotion) {
      this.currentTilt = targetTilt;
      this.tiltVelocity = 0;
    } else {
      const springK = 24;
      const damping = 6.5;
      this.tiltVelocity += ((targetTilt - this.currentTilt) * springK - this.tiltVelocity * damping) * safeDt;
      this.currentTilt += this.tiltVelocity * safeDt;
    }
    this.beamPivot.rotation.z = this.currentTilt;
    this.leftPanPivot.rotation.z = -this.currentTilt;
    this.rightPanPivot.rotation.z = -this.currentTilt;

    const balanced = this.active && isBalanced(this.puzzle, this.weights);
    this.pointerMat.color.setHex(balanced ? 0x2f9e44 : 0xff6b6b);

    // Cheerful beaver idle & celebration hop
    const hop = reducedMotion
      ? 0
      : this.celebrateTimer > 0
        ? Math.abs(Math.sin(elapsed * 12)) * 0.45
        : Math.sin(elapsed * 2.5) * 0.05;
    this.beaverGroup.position.y = 0.35 + hop;
  }
}
