import * as THREE from 'three';
import { COLORS, mix, type PotId } from '../../games/colors/logic';
import { syncGearUnlocks, updateProfile } from '../../shared/profile';
import type { GearItem } from '../../shared/gear';
import { mulberry32 } from '../../shared/rng';
import { playSfx } from '../../shared/sfx';
import { loadProgress, type Progress } from '../../shared/storage';
import { speakEnglish } from '../../shared/voice';
import { distToRailway, getTerrainHeight, isNearAnyPadOrPath, LANDMARK_PADS, type CollisionWorld } from '../engine/terrain';
import { addInkOutline, createCanvasBadgeTexture, createSignSprite, disposeObjectTree, toonMat } from '../engine/toonMaterials';
import type { Interactable } from '../engine/inputController';
import type { RoamingVillager } from '../entities/livingIsland';
import { generateDynamicQuest } from './questGenerator';
import type { DynamicQuest } from './questTypes';

export interface QuestDirectorCallbacks {
  onQuestChanged(quest: DynamicQuest | null): void;
  onQuestCompleted(message: string, newGear: GearItem[], progress: Progress): void;
  onCarryChanged(carrying: boolean): void;
  onPropsCleared?(): void;
}

export class QuestDirector {
  readonly group = new THREE.Group();
  private readonly rng = mulberry32((Date.now() ^ 0x9973) >>> 0);
  private readonly villagers: RoamingVillager[];
  private readonly callbacks: QuestDirectorCallbacks;
  private readonly collisions?: CollisionWorld;
  private readonly avoidSpots: readonly { x: number; z: number }[];

  private activeQuest: DynamicQuest | null = null;
  private questSeq = 0;
  private deliveryPickedUp = false;
  private wildBowl: PotId[] = [];
  private signProgress = '';
  private beaconTarget = new THREE.Vector3(0, 2, 0);
  private beaconGroup = new THREE.Group();
  private beaconStar: THREE.Mesh;
  private beaconBeam: THREE.Mesh;
  private beaconBeamMat: THREE.MeshBasicMaterial;
  private beaconHalo: THREE.Mesh;
  private beaconHaloMat: THREE.MeshBasicMaterial;
  private cooldownTimer = 0;
  private interactables: Interactable[] = [];
  private animTime = 0;

  constructor(
    villagers: RoamingVillager[],
    callbacks: QuestDirectorCallbacks,
    collisions?: CollisionWorld,
    avoidSpots: readonly { x: number; z: number }[] = [],
  ) {
    this.villagers = villagers;
    this.callbacks = callbacks;
    this.collisions = collisions;
    this.avoidSpots = avoidSpots;

    this.beaconStar = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.45),
      toonMat(0xffd23f, { emissive: 0xffd23f, emissiveIntensity: 0.7 }),
    );
    this.beaconBeamMat = new THREE.MeshBasicMaterial({
      color: 0xffd23f,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.beaconBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.55, 8.5, 10, 1, true),
      this.beaconBeamMat,
    );
    this.beaconHaloMat = new THREE.MeshBasicMaterial({
      color: 0xffd23f,
      transparent: true,
      opacity: 0.6,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.beaconHalo = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1.35, 24),
      this.beaconHaloMat,
    );
    this.beaconHalo.rotation.x = -Math.PI / 2;

    this.beaconGroup.add(this.beaconBeam, this.beaconHalo, this.beaconStar);
    this.beaconGroup.visible = false;
    this.group.add(this.beaconGroup);

    this.spawnNextQuest();
  }

  getActiveQuest(): DynamicQuest | null {
    return this.activeQuest;
  }

  getGuideTarget(): THREE.Vector3 {
    return this.beaconTarget.clone();
  }

  getInteractables(): Interactable[] {
    return this.interactables;
  }

  private clearProps(): void {
    this.interactables = [];
    this.callbacks.onPropsCleared?.();
    for (const child of [...this.group.children]) {
      if (child === this.beaconGroup) continue;
      disposeObjectTree(child);
      this.group.remove(child);
    }
  }

  spawnNextQuest(): void {
    this.clearProps();
    this.deliveryPickedUp = false;
    this.wildBowl = [];
    this.signProgress = '';
    this.callbacks.onCarryChanged(false);

    const summaries = this.villagers.map((v) => ({
      id: v.id,
      name: v.name,
      emoji: v.emoji,
      hat: v.hat,
      glasses: v.glasses,
      badge: v.badge,
    }));
    this.activeQuest = generateDynamicQuest(this.rng, this.questSeq++, summaries);
    this.buildQuestProps(this.activeQuest);
    this.callbacks.onQuestChanged(this.activeQuest);
  }

  private syncBeacon(elapsed: number): void {
    const x = this.beaconTarget.x;
    const z = this.beaconTarget.z;
    const groundY = getTerrainHeight(x, z);

    this.beaconStar.position.set(
      x,
      this.beaconTarget.y + Math.sin(elapsed * 3.8) * 0.3,
      z,
    );
    this.beaconStar.rotation.y = elapsed * 2.2;

    this.beaconBeam.position.set(x, groundY + 4.25, z);
    this.beaconBeamMat.opacity = 0.22 + Math.sin(elapsed * 2.4) * 0.05;

    this.beaconHalo.position.set(x, groundY + 0.16, z);
    const pulse = 1 + Math.sin(elapsed * 3.2) * 0.16;
    this.beaconHalo.scale.set(pulse, pulse, 1);
    this.beaconHaloMat.opacity = 0.56 - Math.sin(elapsed * 3.2) * 0.18;
  }

  private completeQuest(msgEs: string, msgEn: string): void {
    this.clearProps();
    this.beaconGroup.visible = false;
    this.callbacks.onCarryChanged(false);
    playSfx('levelUp');
    speakEnglish(msgEn, { mode: 'event', role: 'event' });

    updateProfile((p) => {
      p.questsCompleted += 1;
    });
    const updated = loadProgress();
    const newGear = syncGearUnlocks(updated);
    this.activeQuest = null;
    this.cooldownTimer = 3.2;
    this.callbacks.onQuestChanged(null);
    this.callbacks.onQuestCompleted(msgEs, newGear, updated);
  }

  private findClearQuestSpot(preferredX: number, preferredZ: number): { x: number; z: number; y: number } {
    const isClear = (x: number, z: number): boolean => {
      if (getTerrainHeight(x, z) < 1.2) return false;
      if (distToRailway(x, z) < 4.5) return false;
      if (isNearAnyPadOrPath(x, z, 0.5)) return false;
      if (this.collisions) {
        for (const c of this.collisions.colliders) {
          if (Math.hypot(x - c.x, z - c.z) < c.radius + 2.8) return false;
        }
      }
      for (const s of this.avoidSpots) {
        if (Math.hypot(x - s.x, z - s.z) < 3.2) return false;
      }
      return true;
    };

    if (isClear(preferredX, preferredZ)) {
      return { x: preferredX, z: preferredZ, y: getTerrainHeight(preferredX, preferredZ) };
    }

    for (let r = 1.0; r <= 18; r += 1.0) {
      const steps = 20;
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        const x = preferredX + Math.cos(a) * r;
        const z = preferredZ + Math.sin(a) * r;
        if (Math.hypot(x, z) > 44) continue;
        if (isClear(x, z)) {
          return { x, z, y: getTerrainHeight(x, z) };
        }
      }
    }

    return { x: preferredX, z: preferredZ, y: getTerrainHeight(preferredX, preferredZ) };
  }

  private buildQuestProps(q: DynamicQuest): void {
    this.beaconGroup.visible = true;

    if (q.kind === 'delivery') {
      const spot = this.findClearQuestSpot(q.pickupSpot.x, q.pickupSpot.z);
      const y = spot.y;
      const crate = new THREE.Group();
      crate.position.set(spot.x, y, spot.z);
      const box = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.9, 1.15), toonMat(0xffd23f));
      box.position.y = 0.45;
      addInkOutline(box, 1.05);
      const lbl = createSignSprite(`${q.qty}x ${q.productEmoji}`, { bg: '#ffffff', width: 170, height: 76, fontSize: 40, worldWidth: 1.6 });
      lbl.position.y = 1.6;
      crate.add(box, lbl);
      this.group.add(crate);
      this.beaconTarget.set(spot.x, y + 2.8, spot.z);

      this.interactables.push({
        id: `${q.id}-pickup`,
        label: `Recoger ${q.qty} ${q.productName.es} ${q.productEmoji}`,
        object: crate,
        radius: 3.4,
        getPosition: (out) => (out ? out.copy(crate.position) : crate.position.clone()),
        onInteract: () => {
          if (this.activeQuest?.id !== q.id || this.deliveryPickedUp) return;
          this.deliveryPickedUp = true;
          crate.visible = false;
          this.callbacks.onCarryChanged(true);
          playSfx('pop');
          speakEnglish(`Got it! Deliver to ${q.recipientName}!`, { mode: 'event' });
          const targetV = this.villagers.find((v) => v.id === q.recipientVillagerId);
          if (targetV) {
            this.beaconTarget.copy(targetV.group.position);
            this.beaconTarget.y += 3.2;
          }
        },
      });
    } else if (q.kind === 'treasure-hunt') {
      const spot = this.findClearQuestSpot(q.targetSpot.x, q.targetSpot.z);
      const y = spot.y;
      const xSpot = new THREE.Group();
      xSpot.position.set(spot.x, y + 0.08, spot.z);
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.0, 0.14, 14), toonMat(0xffd23f));
      const lbl = createSignSprite('❌ ¡Cavar!', { bg: '#ff6b6b', fg: '#ffffff', width: 180, height: 72, fontSize: 36, worldWidth: 1.8 });
      lbl.position.y = 1.35;
      xSpot.add(disc, lbl);
      this.group.add(xSpot);
      this.beaconTarget.set(spot.x, y + 2.6, spot.z);

      this.interactables.push({
        id: `${q.id}-dig`,
        label: '⛏️ ¡Cavar tesoro!',
        object: xSpot,
        radius: 3.6,
        getPosition: (out) => (out ? out.copy(xSpot.position) : xSpot.position.clone()),
        onInteract: () => {
          if (this.activeQuest?.id !== q.id) return;
          this.completeQuest(
            `🎉 ¡Tesoro encontrado: ${q.rewardEmoji}! (+1 misión)`,
            'You found the hidden island treasure!',
          );
        },
      });
    } else if (q.kind === 'wild-chameleon') {
      const spot = this.findClearQuestSpot(q.spot.x, q.spot.z);
      const y = spot.y;
      this.beaconTarget.set(spot.x, y + 2.8, spot.z);
      const chamMat = toonMat(0xedf2f7);
      const cham = new THREE.Mesh(new THREE.SphereGeometry(0.75, 12, 10), chamMat);
      cham.scale.set(1.3, 0.9, 0.85);
      cham.position.set(spot.x, y + 0.72, spot.z);
      addInkOutline(cham, 1.06);
      const lbl = createSignSprite(`🦎 ${COLORS[q.targetColor].name.es}`, { bg: '#bdf5d2', fg: '#17734b', width: 220, height: 70, fontSize: 34, worldWidth: 2.0 });
      lbl.position.set(spot.x, y + 2.0, spot.z);
      this.group.add(cham, lbl);

      q.availablePots.forEach((potId, idx) => {
        const px = spot.x + (idx - (q.availablePots.length - 1) / 2) * 1.9;
        const pz = spot.z + 1.8;
        const py = getTerrainHeight(px, pz);
        const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.36, 0.6, 10), toonMat(COLORS[potId].hex));
        pot.position.set(px, py + 0.3, pz);
        addInkOutline(pot, 1.06);
        this.group.add(pot);

        this.interactables.push({
          id: `${q.id}-pot-${potId}`,
          label: `${COLORS[potId].emoji} ${COLORS[potId].name.es}`,
          object: pot,
          radius: 3.8,
          getPosition: (out) => (out ? out.copy(pot.position) : pot.position.clone()),
          onInteract: () => {
            if (this.activeQuest?.id !== q.id) return;
            if (!this.wildBowl.includes(potId)) this.wildBowl.push(potId);
            const mixed = mix(this.wildBowl);
            if (mixed) chamMat.color.set(COLORS[mixed].hex);
            playSfx('splash');
            speakEnglish(COLORS[potId].name.en, { mode: 'click' });
            if (mixed === q.targetColor) {
              this.completeQuest(
                `🎨 ¡Camaleón ${COLORS[q.targetColor].name.es} listo! (+1 misión)`,
                `Lovely ${COLORS[q.targetColor].name.en}! Quest complete!`,
              );
            } else if (this.wildBowl.length >= 2) {
              this.wildBowl = [];
              chamMat.color.set(0xedf2f7);
              playSfx('oops');
            }
          },
        });
      });
    } else if (q.kind === 'stepping-stones') {
      const spot = this.findClearQuestSpot(q.spot.x, q.spot.z);
      const y = spot.y;
      this.beaconTarget.set(spot.x, y + 2.8, spot.z);
      const seqLabel = createSignSprite(q.sequence.map((n) => (n === null ? '?' : String(n))).join(' · '), {
        bg: '#fffaf0',
        fg: '#1f1b3d',
        width: 280,
        height: 76,
        fontSize: 38,
        worldWidth: 2.8,
      });
      seqLabel.position.set(spot.x, y + 2.0, spot.z);
      this.group.add(seqLabel);

      q.choices.forEach((choice, idx) => {
        const sx = spot.x + (idx - (q.choices.length - 1) / 2) * 1.9;
        const sz = spot.z + 1.5;
        const sy = getTerrainHeight(sx, sz);
        const stone = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.78, 0.3, 8), toonMat(0xebe3ff));
        stone.position.set(sx, sy + 0.15, sz);
        addInkOutline(stone, 1.05);
        const num = createSignSprite(String(choice), { bg: '#ffd23f', fg: '#1f1b3d', width: 96, height: 96, shape: 'circle', fontSize: 52, worldWidth: 0.95 });
        num.position.set(sx, sy + 0.95, sz);
        this.group.add(stone, num);

        this.interactables.push({
          id: `${q.id}-stone-${choice}`,
          label: `Piedra ${choice}`,
          object: stone,
          radius: 3.8,
          getPosition: (out) => (out ? out.copy(stone.position) : stone.position.clone()),
          onInteract: () => {
            if (this.activeQuest?.id !== q.id) return;
            if (choice === q.answer) {
              this.completeQuest(
                `🌟 ¡Número ${choice}! ¡Piedras activadas! (+1 misión)`,
                'Well done! Stepping stone puzzle solved!',
              );
            } else {
              playSfx('oops');
              speakEnglish('Try another number!', { mode: 'event' });
            }
          },
        });
      });
    } else if (q.kind === 'runaway-sign') {
      const spot = this.findClearQuestSpot(q.spot.x, q.spot.z);
      const y = spot.y;
      this.beaconTarget.set(spot.x, y + 2.8, spot.z);
      const signBadge = createSignSprite(q.wordEmoji, { bg: '#ffd23f', width: 140, height: 140, shape: 'circle', fontSize: 80, worldWidth: 1.5 });
      signBadge.position.set(spot.x, y + 2.3, spot.z);
      this.group.add(signBadge);

      q.scrambledLetters.forEach((letter, idx) => {
        const a = (idx / q.scrambledLetters.length) * Math.PI * 2;
        const lx = spot.x + Math.cos(a) * 2.4;
        const lz = spot.z + Math.sin(a) * 2.4;
        const ly = getTerrainHeight(lx, lz);
        const orb = new THREE.Mesh(
          new THREE.BoxGeometry(0.95, 0.95, 0.95),
          toonMat(0xbdeff7),
        );
        orb.position.set(lx, ly + 0.65, lz);
        addInkOutline(orb, 1.05);
        const face = new THREE.Sprite(new THREE.SpriteMaterial({
          map: createCanvasBadgeTexture(letter, { bg: '#ffffff', fg: '#1f1b3d', width: 96, height: 96, shape: 'circle', fontSize: 56 }),
          transparent: true,
        }));
        face.scale.set(0.9, 0.9, 1);
        face.position.set(lx, ly + 1.55, lz);
        this.group.add(orb, face);

        this.interactables.push({
          id: `${q.id}-letter-${idx}`,
          label: `Letra ${letter}`,
          object: orb,
          radius: 3.6,
          getPosition: (out) => (out ? out.copy(orb.position) : orb.position.clone()),
          onInteract: () => {
            if (this.activeQuest?.id !== q.id) return;
            const expected = q.wordAnswer[this.signProgress.length];
            if (letter === expected) {
              this.signProgress += letter;
              orb.visible = false;
              face.visible = false;
              playSfx('pop');
              speakEnglish(letter, { mode: 'click' });
              if (this.signProgress === q.wordAnswer) {
                this.completeQuest(
                  `🎉 ¡Escribiste ${q.wordAnswer} (${q.wordEnglish})! (+1 misión)`,
                  `Brilliant! ${q.wordEnglish}!`,
                );
              }
            } else {
              playSfx('oops');
              speakEnglish(`Look for letter ${expected}!`, { mode: 'event' });
            }
          },
        });
      });
    } else if (q.kind === 'village-mystery') {
      // Point toward the plaza area rather than revealing the exact culprit villager.
      this.beaconTarget.set(LANDMARK_PADS.plaza.x, LANDMARK_PADS.plaza.height + 3.4, LANDMARK_PADS.plaza.z);
    }
    this.syncBeacon(this.animTime);
  }

  /** Called when the player interacts with a roaming villager in the open world. */
  handleVillagerInteract(villager: RoamingVillager): boolean {
    const q = this.activeQuest;
    if (!q) return false;

    if (q.kind === 'delivery' && this.deliveryPickedUp && villager.id === q.recipientVillagerId) {
      this.completeQuest(
        `🎁 ¡Entregado a ${villager.name}! ¡Gracias! (+1 misión)`,
        `Thank you for delivering to ${villager.name}!`,
      );
      return true;
    }

    if (q.kind === 'village-mystery') {
      if (villager.id === q.targetVillagerId) {
        this.completeQuest(
          `🔎 ¡Exacto! Era ${villager.name} ${villager.emoji}. (+1 misión)`,
          `Case closed! It was ${villager.name}!`,
        );
        return true;
      }
      playSfx('oops');
      speakEnglish(`Not ${villager.name}! Check the clues!`, { mode: 'event' });
      return true;
    }
    return false;
  }

  update(dt: number, elapsed: number): void {
    this.animTime += dt;
    if (!this.activeQuest) {
      this.cooldownTimer -= dt;
      if (this.cooldownTimer <= 0) {
        this.spawnNextQuest();
      }
      return;
    }

    if (this.activeQuest.kind === 'village-mystery') {
      this.beaconTarget.set(LANDMARK_PADS.plaza.x, LANDMARK_PADS.plaza.height + 3.4, LANDMARK_PADS.plaza.z);
    } else if (this.activeQuest.kind === 'delivery' && this.deliveryPickedUp) {
      const recipientId = this.activeQuest.recipientVillagerId;
      const v = this.villagers.find((x) => x.id === recipientId);
      if (v) {
        this.beaconTarget.copy(v.group.position);
        this.beaconTarget.y += 3.4;
      }
    }

    if (this.beaconGroup.visible) {
      this.syncBeacon(elapsed);
    }
  }
}
