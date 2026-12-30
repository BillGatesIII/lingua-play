import * as THREE from 'three';
import {
  evaluateMelodyTap,
  generateMelody,
  MELODY_BADGES,
  MELODY_LENGTH,
  melodyMistake,
  SHELL_BY_ID,
  SHELL_NOTES,
  type MelodyPuzzle,
  type ShellNoteId,
} from '../../games/melody/logic';
import { diagnoseMelodyMistake } from '../../shared/coach';
import { mulberry32, shuffle } from '../../shared/rng';
import { playNote, playSfx } from '../../shared/sfx';
import { speakEnglish, stopSpeech } from '../../shared/voice';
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

interface ShellVisual {
  group: THREE.Group;
  shellMesh: THREE.Mesh;
  mat: THREE.MeshToonMaterial;
  ripple: THREE.Mesh;
  rippleMat: THREE.MeshBasicMaterial;
  baseY: number;
  pulse: number;
}

export class MelodyStation3D implements WorldGameStation {
  readonly id = 'melody' as const;
  readonly title = 'Arrecife Musical';
  readonly emoji = '🐚';
  readonly position: THREE.Vector3;
  readonly interactRadius = 8.8;
  readonly cameraPos: THREE.Vector3;
  readonly cameraLookAt: THREE.Vector3;
  readonly group = new THREE.Group();

  private readonly rng = mulberry32(makeStationSeed(0x41a9));
  private ctx: StationContext | null = null;
  private active = false;
  private index = 0;
  private roundBadges: string[] = [];
  private puzzle: MelodyPuzzle = generateMelody(this.rng, 0);
  private played: ShellNoteId[] = [];
  private playingDemo = false;
  private waitingForSpeech = false;
  private done = false;
  private earned: string[] = [];
  private message: string | null = null;
  private mistakes = 0;
  private demoTimers = new Set<number>();
  private demoGen = 0;

  private readonly banner: THREE.Sprite;
  private readonly shells = new Map<ShellNoteId, ShellVisual>();
  private readonly shellGroups: THREE.Group[] = [];
  private readonly octopusGroup = new THREE.Group();
  private readonly batonGroup = new THREE.Group();
  private readonly tentacles: THREE.Mesh[] = [];
  private celebrateTimer = 0;

  constructor(collisions: CollisionWorld) {
    const pad = LANDMARK_PADS.melody;
    this.position = new THREE.Vector3(pad.x, pad.height, pad.z);
    this.group.position.copy(this.position);
    this.cameraPos = new THREE.Vector3(pad.x, pad.height + 5.7, pad.z + 12.8);
    this.cameraLookAt = new THREE.Vector3(pad.x, pad.height + 2.15, pad.z - 0.3);

    // Sunlit coral stone amphitheater base & glowing turquoise tidal pool
    const stageRim = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 5.6, 0.38, 20), toonMat(0xf6dfa8));
    stageRim.position.set(0, 0.19, -0.4);
    stageRim.receiveShadow = true;
    addInkOutline(stageRim, 1.02);
    this.group.add(stageRim);

    const pool = new THREE.Mesh(
      new THREE.CylinderGeometry(3.8, 3.8, 0.42, 20),
      toonMat(0x2ec4b6, { emissive: 0x0e7490, emissiveIntensity: 0.2 }),
    );
    pool.position.set(0, 0.2, -0.4);
    pool.receiveShadow = true;
    this.group.add(pool);

    // Coral pillars flanking the amphitheater
    for (const side of [-1, 1]) {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.48, 3.4, 8), toonMat(0xff7eb6));
      pillar.position.set(side * 4.4, 1.7, -2.1);
      pillar.castShadow = true;
      addInkOutline(pillar, 1.06);
      const pearl = new THREE.Mesh(
        new THREE.SphereGeometry(0.42, 10, 10),
        toonMat(0xfffaf0, { emissive: 0xffd23f, emissiveIntensity: 0.25 }),
      );
      pearl.position.set(side * 4.4, 3.6, -2.1);
      addInkOutline(pearl, 1.07);
      this.group.add(pillar, pearl);
    }

    this.banner = createSignSprite('🐚 Arrecife Musical', {
      bg: '#b8f2e6',
      fg: '#0e7490',
      border: '#1f1b3d',
      width: 340,
      height: 80,
      fontSize: 34,
      worldWidth: 4.5,
    });
    this.banner.position.set(0, 5.2, -2.0);
    this.group.add(this.banner);

    // Sculpted 3D Octopus Conductor "Coral" bobbing in the tidal pool
    this.buildOctopus();
    this.octopusGroup.position.set(0, 0.6, -1.65);
    this.group.add(this.octopusGroup);

    // 5 Interactive Rainbow Singing Sea-Shells in a welcoming front arc
    SHELL_NOTES.forEach((note, idx) => {
      const angle = ((idx - 2) / 2.15) * 0.96;
      const sx = Math.sin(angle) * 4.0;
      const sz = Math.cos(angle) * 2.55 + 0.55;
      const g = new THREE.Group();
      g.position.set(sx, 0.35, sz);
      g.add(createBlobShadow(0.9));

      const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.82, 0.36, 10), toonMat(0xfffaf0));
      pedestal.position.y = 0.18;
      pedestal.receiveShadow = true;
      addInkOutline(pedestal, 1.05);

      const mat = toonMat(note.colorHex, { emissive: note.colorHex, emissiveIntensity: 0.08 });
      const shellMesh = new THREE.Mesh(new THREE.SphereGeometry(0.76, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), mat);
      shellMesh.scale.set(1.12, 0.78, 1.05);
      shellMesh.position.y = 0.42;
      shellMesh.castShadow = true;
      addInkOutline(shellMesh, 1.06);

      // Little glowing pearl bead tucked neatly on the shell lip
      const pearl = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), toonMat(0xfffaf0));
      pearl.position.set(0, 0.32, 0.56);
      shellMesh.add(pearl);

      // Expanding sound-wave ripple ring (decorative only: never steals raycasts)
      const rippleMat = new THREE.MeshBasicMaterial({
        color: note.colorHex,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
      });
      const ripple = new THREE.Mesh(new THREE.RingGeometry(0.65, 0.86, 20), rippleMat);
      ripple.rotation.x = -Math.PI / 2;
      ripple.position.y = 0.46;
      ripple.raycast = () => {};

      const label = createSignSprite(`${note.emoji} ${note.solfege}`, {
        bg: '#ffffff',
        fg: '#1f1b3d',
        width: 170,
        height: 62,
        fontSize: 30,
        worldWidth: 1.45,
      });
      label.position.set(0, 1.75, 0.25);

      g.add(pedestal, shellMesh, ripple, label);
      g.userData.noteId = note.id;
      this.group.add(g);
      this.shellGroups.push(g);
      this.shells.set(note.id, {
        group: g,
        shellMesh,
        mat,
        ripple,
        rippleMat,
        baseY: 0.42,
        pulse: 0,
      });
    });

    collisions.addCircle(pad.x, pad.z - 1.5, 2.8);
  }

  private buildOctopus(): void {
    const bodyMat = toonMat(0xff6b8b);
    const inkMat = toonMat(INK_COLOR);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.92, 16, 14), bodyMat);
    head.scale.set(1.0, 1.12, 0.96);
    head.position.y = 1.45;
    head.castShadow = true;
    addInkOutline(head, 1.055);
    this.octopusGroup.add(head);

    // Big cheerful eyes
    for (const side of [-1, 1]) {
      const white = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 10), toonMat(0xffffff));
      white.position.set(side * 0.34, 1.38, 0.78);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), inkMat);
      pupil.position.set(side * 0.34, 1.38, 0.95);
      this.octopusGroup.add(white, pupil);
    }

    // Little conductor bow tie
    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.38, 4), toonMat(0xffd23f));
      wing.rotation.z = side * Math.PI / 2;
      wing.position.set(side * 0.16, 0.62, 0.75);
      this.octopusGroup.add(wing);
    }

    // 8 waving tentacles
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const tent = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.95, 6, 8), bodyMat);
      tent.position.set(Math.cos(a) * 0.92, 0.45, Math.sin(a) * 0.92);
      tent.rotation.z = -Math.cos(a) * 0.68;
      tent.rotation.x = Math.sin(a) * 0.68;
      tent.castShadow = true;
      addInkOutline(tent, 1.06);
      this.tentacles.push(tent);
      this.octopusGroup.add(tent);
    }

    // Maestro baton held on the right side
    this.batonGroup.position.set(1.1, 1.1, 0.55);
    const baton = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 1.1, 6), toonMat(0xfffaf0));
    baton.position.y = 0.45;
    const tip = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.12),
      toonMat(0xffd23f, { emissive: 0xffd23f, emissiveIntensity: 0.6 }),
    );
    tip.position.y = 1.02;
    this.batonGroup.add(baton, tip);
    this.octopusGroup.add(this.batonGroup);
  }

  private clearDemoTimers(): void {
    for (const id of this.demoTimers) window.clearTimeout(id);
    this.demoTimers.clear();
  }

  private triggerShellVisual(noteId: ShellNoteId): void {
    const vis = this.shells.get(noteId);
    if (vis) vis.pulse = 1.0;
    playNote(SHELL_BY_ID[noteId].freq, 0.3);
  }

  enter(ctx: StationContext): void {
    this.ctx = ctx;
    this.active = true;
    this.banner.visible = false;
    this.index = 0;
    this.done = false;
    this.earned = [];
    this.roundBadges = shuffle(this.rng, MELODY_BADGES).slice(0, MELODY_LENGTH);
    this.startPuzzle();
  }

  exit(): void {
    this.active = false;
    this.banner.visible = true;
    this.demoGen += 1;
    this.clearDemoTimers();
    stopSpeech();
    this.playingDemo = false;
    this.waitingForSpeech = false;
    this.celebrateTimer = 0;
    this.shells.forEach((vis) => {
      vis.pulse = 0;
      vis.rippleMat.opacity = 0;
      vis.shellMesh.position.y = vis.baseY;
      vis.shellMesh.scale.set(1.12, 0.78, 1.05);
      vis.mat.emissiveIntensity = 0.08;
    });
    this.ctx = null;
  }

  private startPuzzle(initialMessage: string | null = null): void {
    this.puzzle = generateMelody(this.rng, this.index);
    this.played = [];
    this.mistakes = 0;
    this.message = initialMessage;
    this.clearDemoTimers();
    const gen = ++this.demoGen;
    this.playingDemo = true;
    this.waitingForSpeech = true;
    this.renderHud();
    speakEnglish(this.puzzle.instruction.en, {
      mode: 'event',
      role: 'event',
      onDone: (reason) => {
        if (!this.active || gen !== this.demoGen) return;
        this.waitingForSpeech = false;
        if (reason === 'preempted') {
          // Player tapped Coral's bubble or triggered other speech; unlock controls cleanly instead of locking!
          this.playingDemo = false;
          this.renderHud();
          return;
        }
        this.renderHud();
        const waitId = window.setTimeout(() => {
          this.demoTimers.delete(waitId);
          if (!this.active || gen !== this.demoGen) return;
          this.playDemo(false, true);
        }, 280);
        this.demoTimers.add(waitId);
      },
    });
  }

  private playDemo(clearMessage = true, interruptSpeech = true): void {
    if (interruptSpeech) stopSpeech();
    this.clearDemoTimers();
    const gen = ++this.demoGen;
    this.waitingForSpeech = false;
    this.playingDemo = true;
    this.played = [];
    if (clearMessage) this.message = null;
    this.renderHud();

    this.puzzle.demo.forEach((noteId, i) => {
      const id = window.setTimeout(() => {
        this.demoTimers.delete(id);
        if (!this.active || gen !== this.demoGen) return;
        this.triggerShellVisual(noteId);
      }, 360 + i * 540);
      this.demoTimers.add(id);
    });

    const endId = window.setTimeout(() => {
      this.demoTimers.delete(endId);
      if (!this.active || gen !== this.demoGen) return;
      this.playingDemo = false;
      this.renderHud();
    }, 360 + this.puzzle.demo.length * 540 + 180);
    this.demoTimers.add(endId);
  }

  private tapShell(noteId: ShellNoteId): void {
    if (this.done || this.playingDemo || !this.ctx) return;
    this.triggerShellVisual(noteId);

    const nextPlayed = [...this.played, noteId];
    const res = evaluateMelodyTap(this.puzzle, nextPlayed);
    if (res.status === 'wrong') {
      this.mistakes += 1;
      this.played = [];
      playSfx('oops');
      const fb = melodyMistake(this.rng, this.puzzle.mode);
      const advice = diagnoseMelodyMistake(this.puzzle, res.wrongIndex, res.expected);
      this.message = fb.text.es;
      speakEnglish(this.mistakes >= 2 ? advice.hint : fb.text.en, { mode: 'event', role: 'event' });
      this.renderHud();
      return;
    }

    this.played = nextPlayed;
    if (res.status === 'solved') {
      playSfx('levelUp');
      this.celebrateTimer = 1.1;
      const badge = this.roundBadges[this.index] ?? MELODY_BADGES[this.index % MELODY_BADGES.length];
      this.earned.push(badge);
      awardStationReward(this.ctx, (p) => {
        p.melody.played += 1;
        if (!p.melody.badges.includes(badge)) p.melody.badges.push(badge);
      });
      this.index += 1;
      if (this.index >= MELODY_LENGTH) {
        this.done = true;
        finishStationRound(this.ctx);
        this.renderHud();
      } else {
        this.startPuzzle(`🎶 ¡Bravo! Ganaste ${badge}. Escucha la siguiente melodía.`);
      }
      return;
    }

    this.message = null;
    this.renderHud();
  }

  private renderHud(): void {
    if (!this.ctx || !this.active) return;
    const ctx = this.ctx;
    if (this.done) {
      renderStationHud(ctx.hudRoot, {
        stationId: this.id,
        earned: this.earned,
        title: '🐚 Arrecife Musical',
        noun: 'Melodía',
        index: MELODY_LENGTH,
        total: MELODY_LENGTH,
        onExit: () => ctx.exitStation(),
        endCard: {
          title: '🎶 ¡Concierto del arrecife!',
          art: h('p', { class: 'big-emoji' }, this.earned.join(' ')),
          body: `¡Tocaste las ${MELODY_LENGTH} melodías mágicas del arrecife!`,
          againLabel: 'Tocar de nuevo',
          againVoice: 'Play again',
          onAgain: () => {
            this.index = 0;
            this.done = false;
            this.earned = [];
            this.roundBadges = shuffle(this.rng, MELODY_BADGES).slice(0, MELODY_LENGTH);
            this.startPuzzle();
          },
          onBreakChange: () => this.renderHud(),
        },
      });
      return;
    }

    const progressDots = this.puzzle.expected
      .map((n, i) => (i < this.played.length ? SHELL_BY_ID[n].emoji : '○'))
      .join(' ');
    const tag = this.puzzle.mode === 'mirror' ? '🪞 ¡AL REVÉS!' : '🎵 Eco';

    renderStationHud(ctx.hudRoot, {
      stationId: this.id,
      earned: this.earned,
      title: '🐚 Arrecife Musical',
      noun: 'Melodía',
      index: this.index,
      total: MELODY_LENGTH,
      bubble: {
        emoji: '🐙',
        name: 'Coral el pulpo director',
        englishName: 'Coral the octopus conductor',
        text: this.puzzle.instruction.es,
        englishText: this.puzzle.instruction.en,
        extra: h('p', { class: 'st-hud__chip' }, `${tag} · ${progressDots}`),
      },
      message: this.message,
      actions: [
        Button(this.waitingForSpeech ? '🗣️ Escucha…' : this.playingDemo ? '🎵 Sonando…' : '🔊 Escuchar', {
          variant: 'secondary',
          disabled: this.playingDemo && !this.waitingForSpeech,
          focusKey: 'melody-listen',
          onClick: () => this.playDemo(),
        }),
        ...SHELL_NOTES.map((s) => Button(`${s.emoji} ${s.solfege}`, {
          variant: 'ghost',
          disabled: this.playingDemo,
          onClick: () => this.tapShell(s.id),
        })),
      ],
      onExit: () => ctx.exitStation(),
    });
  }

  onPointerMove(raycaster: THREE.Raycaster): string | null {
    if (this.done || this.playingDemo) return null;
    const hits = raycaster.intersectObjects(this.shellGroups, true);
    if (hits.length === 0) return null;
    const id = pickUserData<ShellNoteId>(hits[0].object, 'noteId');
    if (!id) return null;
    const s = SHELL_BY_ID[id];
    return `${s.emoji} ${s.name.es} (${s.solfege})`;
  }

  onPointerClick(raycaster: THREE.Raycaster): boolean {
    if (this.done || this.playingDemo) return false;
    const hits = raycaster.intersectObjects(this.shellGroups, true);
    if (hits.length === 0) return false;
    const id = pickUserData<ShellNoteId>(hits[0].object, 'noteId');
    if (!id) return false;
    this.tapShell(id);
    return true;
  }

  update(dt: number, elapsed: number, reducedMotion = false): void {
    if (this.celebrateTimer > 0) this.celebrateTimer = Math.max(0, this.celebrateTimer - dt);

    if (reducedMotion) {
      this.octopusGroup.position.y = 0.6;
      this.octopusGroup.rotation.y = 0;
      this.batonGroup.rotation.z = -0.35;
      this.tentacles.forEach((t) => { t.position.y = 0.45; });
    } else {
      const bounce = this.celebrateTimer > 0 ? Math.abs(Math.sin(elapsed * 11)) * 0.45 : Math.sin(elapsed * 2.4) * 0.1;
      this.octopusGroup.position.y = 0.6 + bounce;
      this.octopusGroup.rotation.y = this.celebrateTimer > 0 ? Math.sin(elapsed * 9) * 0.45 : Math.sin(elapsed * 1.1) * 0.12;
      this.batonGroup.rotation.z = -0.35 + Math.sin(elapsed * (this.playingDemo ? 10 : 3.2)) * 0.42;

      this.tentacles.forEach((t, idx) => {
        t.position.y = 0.45 + Math.sin(elapsed * 3.4 + idx * 0.9) * 0.08;
      });
    }

    this.shells.forEach((vis) => {
      if (vis.pulse > 0) {
        vis.pulse = Math.max(0, vis.pulse - dt * 2.2);
        const s = Math.sin(vis.pulse * Math.PI);
        vis.shellMesh.position.y = reducedMotion ? vis.baseY : vis.baseY + s * 0.42;
        vis.shellMesh.scale.set(
          reducedMotion ? 1.12 : 1.12 + s * 0.18,
          reducedMotion ? 0.78 : 0.78 + s * 0.22,
          reducedMotion ? 1.05 : 1.05 + s * 0.18,
        );
        vis.mat.emissiveIntensity = 0.08 + s * 0.95;
        const rScale = 1 + (1 - vis.pulse) * 1.35;
        vis.ripple.scale.setScalar(rScale);
        vis.rippleMat.opacity = reducedMotion ? 0 : vis.pulse * 0.75;
      } else {
        vis.shellMesh.position.y = vis.baseY;
        vis.shellMesh.scale.set(1.12, 0.78, 1.05);
        vis.mat.emissiveIntensity = 0.08;
        vis.rippleMat.opacity = 0;
      }
    });
  }
}
