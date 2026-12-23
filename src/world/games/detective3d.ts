import * as THREE from 'three';
import {
  caseBriefing,
  CASES_PER_ROUND,
  generateCase,
  MYSTERIES,
  SNACKS,
  wrongAccusationAlibi,
  type CaseFile,
  type Suspect,
} from '../../games/detective/logic';
import { diagnoseDetectiveMistake } from '../../shared/coach';
import { mulberry32, shuffle } from '../../shared/rng';
import { playSfx } from '../../shared/sfx';
import { speakEnglish } from '../../shared/voice';
import { Button } from '../../ui/components';
import { h } from '../../ui/dom';
import { LANDMARK_PADS, type CollisionWorld } from '../engine/terrain';
import { addInkOutline, createBlobShadow, createSignSprite, toonMat } from '../engine/toonMaterials';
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

export class DetectiveStation3D implements WorldGameStation {
  readonly id = 'detective' as const;
  readonly title = 'Plaza de Pistas';
  readonly emoji = '🔎';
  readonly position: THREE.Vector3;
  readonly interactRadius = 7.8;
  readonly cameraPos: THREE.Vector3;
  readonly cameraLookAt: THREE.Vector3;
  readonly group = new THREE.Group();

  private readonly rng = mulberry32(makeStationSeed(0x4099));
  private ctx: StationContext | null = null;
  private active = false;
  private index = 0;
  private caseMysteries: (typeof MYSTERIES)[number][] = [];
  private caseFile: CaseFile = generateCase(this.rng, 0);
  private eliminated = new Set<string>();
  private selectedId: string | null = null;
  private done = false;
  private earned: string[] = [];
  private message: string | null = null;
  private mistakes = 0;

  private readonly lineupGroup = new THREE.Group();
  private readonly banner: THREE.Sprite;
  private readonly suspectMeshes = new Map<string, THREE.Group>();
  private animTime = 0;

  constructor(collisions: CollisionWorld) {
    const pad = LANDMARK_PADS.detective;
    this.position = new THREE.Vector3(pad.x, pad.height, pad.z);
    this.group.position.copy(this.position);
    this.cameraPos = new THREE.Vector3(pad.x, pad.height + 5.2, pad.z + 10.6);
    this.cameraLookAt = new THREE.Vector3(pad.x, pad.height + 1.5, pad.z - 0.5);

    // Stone courtyard ring
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(6.2, 6.5, 0.22, 16), toonMat(0xebe3ff));
    floor.position.y = 0.1;
    floor.receiveShadow = true;
    this.group.add(floor);

    this.banner = createSignSprite('🔎 Plaza de Pistas', {
      bg: '#fff3a8',
      fg: '#1f1b3d',
      width: 340,
      height: 80,
      fontSize: 34,
      worldWidth: 4.5,
    });
    this.banner.position.set(0, 4.9, -2.5);
    this.group.add(this.banner);

    // Decorative magnifying arch
    const arch = new THREE.Mesh(new THREE.TorusGeometry(2.8, 0.22, 8, 20, Math.PI), toonMat(0xf5a800));
    arch.position.set(0, 1.8, -3.2);
    this.group.add(arch);

    this.group.add(this.lineupGroup);
    collisions.addCircle(pad.x, pad.z - 3.2, 1.1);
  }

  enter(ctx: StationContext): void {
    this.ctx = ctx;
    this.active = true;
    this.banner.visible = false;
    this.index = 0;
    this.done = false;
    this.earned = [];
    this.caseMysteries = shuffle(this.rng, MYSTERIES).slice(0, CASES_PER_ROUND);
    this.startCase();
  }

  exit(): void {
    this.active = false;
    this.banner.visible = true;
    this.ctx = null;
  }

  private startCase(): void {
    this.caseFile = generateCase(this.rng, this.index, this.caseMysteries[this.index]);
    this.eliminated.clear();
    this.selectedId = this.caseFile.suspects[0]?.id ?? null;
    this.mistakes = 0;
    this.message = null;
    this.rebuildLineup();
    speakEnglish(caseBriefing(this.caseFile, 'en'), { mode: 'event', role: 'event' });
    this.renderHud();
  }

  private buildSuspectMesh(s: Suspect): THREE.Group {
    const g = new THREE.Group();
    g.add(createBlobShadow(0.75));

    const padColor = s.animal.habitat === 'water' ? 0x38bdf8 : 0x52c46c;
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.92, 0.24, 12), toonMat(padColor));
    ped.position.y = 0.12;
    g.add(ped);

    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 0.34, 8, 10), toonMat(0xfffaf0));
    body.position.y = 0.72;
    body.castShadow = true;
    addInkOutline(body, 1.05);
    g.add(body);

    const face = createSignSprite(s.animal.emoji, {
      bg: '#ffffff',
      width: 120,
      height: 120,
      shape: 'circle',
      fontSize: 66,
      worldWidth: 1.15,
    });
    face.position.y = 1.88;
    g.add(face);

    // 3D Glasses
    if (s.glasses) {
      const gBadge = createSignSprite('👓', { bg: '#ffd23f', width: 92, height: 64, fontSize: 40, worldWidth: 0.72 });
      gBadge.position.set(0.58, 1.88, 0.35);
      g.add(gBadge);
    }
    // 3D Hat seated cleanly on top of the circular animal face sprite
    if (s.hat === 'cap') {
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.36, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), toonMat(0x0e7490));
      cap.position.y = 2.52;
      g.add(cap);
    } else if (s.hat === 'crown') {
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.25, 0.34, 6), toonMat(0xffd23f));
      crown.position.y = 2.66;
      g.add(crown);
    }
    // Snack badge + name/number plaque
    const snack = createSignSprite(SNACKS[s.snack].emoji, { bg: '#fffaf0', width: 80, height: 80, shape: 'circle', fontSize: 44, worldWidth: 0.65 });
    snack.position.set(-0.62, 1.05, 0.35);
    g.add(snack);

    const plaque = createSignSprite(`${s.name} #${s.badge}`, {
      bg: '#1f1b3d',
      fg: '#ffd23f',
      border: '#ffd23f',
      width: 190,
      height: 60,
      fontSize: 32,
      worldWidth: 1.55,
    });
    plaque.position.set(0, 0.45, 0.85);
    g.add(plaque);

    g.userData.suspectId = s.id;
    return g;
  }

  private rebuildLineup(): void {
    clearGroup(this.lineupGroup);
    this.suspectMeshes.clear();

    const list = this.caseFile.suspects;
    const spacing = list.length <= 4 ? 2.6 : 1.95;
    list.forEach((s, idx) => {
      const m = this.buildSuspectMesh(s);
      const x = (idx - (list.length - 1) / 2) * spacing;
      m.position.set(x, 0.2, 0);
      this.suspectMeshes.set(s.id, m);
      this.lineupGroup.add(m);
    });
  }

  private selectOrToggle(id: string): void {
    if (this.selectedId === id) {
      if (this.eliminated.has(id)) this.eliminated.delete(id);
      else this.eliminated.add(id);
      playSfx('step');
    } else {
      this.selectedId = id;
      playSfx('pop');
      const s = this.caseFile.suspects.find((x) => x.id === id);
      if (s) speakEnglish(s.name, { mode: 'click' });
    }
    this.message = null;
    this.renderHud();
  }

  private accuse(id: string): void {
    if (this.done || !this.ctx) return;
    const suspect = this.caseFile.suspects.find((s) => s.id === id);
    if (!suspect) return;

    if (id === this.caseFile.culpritId) {
      playSfx('levelUp');
      const badge = this.caseFile.mystery.emoji;
      this.earned.push(badge);
      awardStationReward(this.ctx, (p) => {
        p.detective.solved += 1;
        if (!p.detective.badges.includes(badge)) p.detective.badges.push(badge);
      });
      this.index += 1;
      if (this.index >= CASES_PER_ROUND) {
        this.done = true;
        finishStationRound(this.ctx);
      } else {
        this.startCase();
        this.message = `🎉 ¡Caso resuelto! Era ${suspect.name}.`;
      }
    } else {
      this.mistakes += 1;
      playSfx('oops');
      const alibi = wrongAccusationAlibi(suspect, this.rng);
      const advice = diagnoseDetectiveMistake(suspect, this.caseFile.clues);
      this.message = alibi.es;
      speakEnglish(this.mistakes >= 2 ? advice.hint : alibi.en, { mode: 'event', role: 'event' });
    }
    this.renderHud();
  }

  private renderHud(): void {
    if (!this.ctx || !this.active) return;
    const ctx = this.ctx;
    if (this.done) {
      renderStationHud(ctx.hudRoot, {
        title: '🔎 Plaza de Pistas',
        noun: 'Caso',
        stationId: this.id,
        earned: this.earned,
        index: CASES_PER_ROUND,
        total: CASES_PER_ROUND,
        onExit: () => ctx.exitStation(),
        endCard: {
          title: '🏆 ¡Gran detective!',
          art: h('p', { class: 'big-emoji' }, this.earned.join(' ')),
          body: `Resolviste ${CASES_PER_ROUND} misterios en la plaza.`,
          againLabel: 'Más misterios',
          againVoice: 'More mysteries',
          onAgain: () => {
            this.index = 0;
            this.done = false;
            this.earned = [];
            this.caseMysteries = shuffle(this.rng, MYSTERIES).slice(0, CASES_PER_ROUND);
            this.startCase();
          },
          onBreakChange: () => this.renderHud(),
        },
      });
      return;
    }

    const sel = this.caseFile.suspects.find((s) => s.id === this.selectedId);
    renderStationHud(ctx.hudRoot, {
      title: '🔎 Plaza de Pistas',
      noun: 'Caso',
      stationId: this.id,
      earned: this.earned,
      index: this.index,
      total: CASES_PER_ROUND,
      bubble: {
        emoji: '🦜',
        name: 'Inspector Loro',
        englishName: 'Inspector Parrot',
        text: caseBriefing(this.caseFile, 'es'),
        englishText: caseBriefing(this.caseFile, 'en'),
        extra: sel ? h('p', { class: 'st-hud__chip' }, `Seleccionado: ${sel.animal.emoji} ${sel.name} #${sel.badge}`) : null,
      },
      message: this.message,
      actions: [
        ...this.caseFile.suspects.map((s) => Button(
          `${this.eliminated.has(s.id) ? '❌' : s.animal.emoji} ${s.name}`,
          {
            variant: this.selectedId === s.id ? 'secondary' : 'ghost',
            onClick: () => {
              this.selectedId = s.id;
              this.renderHud();
            },
          },
        )),
        sel ? Button(`🔎 Acusar a ${sel.name}`, { variant: 'primary', large: true, onClick: () => this.accuse(sel.id) }) : null,
      ],
      onExit: () => ctx.exitStation(),
    });
  }

  onPointerMove(raycaster: THREE.Raycaster): string | null {
    if (!this.active || this.done) return null;
    const hits = raycaster.intersectObjects([...this.suspectMeshes.values()], true);
    if (hits.length === 0) return null;
    const suspectId = pickUserData<string>(hits[0].object, 'suspectId');
    const s = this.caseFile.suspects.find((x) => x.id === suspectId);
    return s ? `${s.animal.emoji} ${s.name} #${s.badge} (clic para elegir)` : null;
  }

  onPointerClick(raycaster: THREE.Raycaster): boolean {
    if (!this.active || this.done) return false;
    const hits = raycaster.intersectObjects([...this.suspectMeshes.values()], true);
    if (hits.length === 0) return false;
    const suspectId = pickUserData<string>(hits[0].object, 'suspectId');
    if (!suspectId) return false;
    this.selectOrToggle(suspectId);
    return true;
  }

  update(dt: number): void {
    this.animTime += dt;
    this.suspectMeshes.forEach((m, id) => {
      const isOut = this.eliminated.has(id);
      const isSel = this.selectedId === id;
      const targetZ = isOut ? -1.8 : isSel ? 0.9 : 0;
      m.position.z += (targetZ - m.position.z) * (1 - Math.exp(-8 * dt));
      m.position.y = isSel ? 0.35 + Math.abs(Math.sin(this.animTime * 4)) * 0.12 : 0.2;
      m.scale.setScalar(isOut ? 0.8 : isSel ? 1.12 : 1.0);
    });
  }
}
