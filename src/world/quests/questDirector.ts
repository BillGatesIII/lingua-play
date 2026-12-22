import * as THREE from 'three';
import { COLORS, mix, type PotId } from '../../games/colors/logic';
import { syncGearUnlocks, updateProfile } from '../../shared/profile';
import type { GearItem } from '../../shared/gear';
import { mulberry32 } from '../../shared/rng';
import { playSfx } from '../../shared/sfx';
import { loadProgress, type Progress } from '../../shared/storage';
import { speakEnglish } from '../../shared/voice';
import { getTerrainHeight, LANDMARK_PADS } from '../engine/terrain';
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

  private activeQuest: DynamicQuest | null = null;
  private questSeq = 0;
  private deliveryPickedUp = false;
  private wildBowl: PotId[] = [];
  private signProgress = '';
  private beaconTarget = new THREE.Vector3(0, 2, 0);
  private beaconMesh: THREE.Mesh;
  private cooldownTimer = 0;
  private interactables: Interactable[] = [];
  private animTime = 0;

  constructor(villagers: RoamingVillager[], callbacks: QuestDirectorCallbacks) {
    this.villagers = villagers;
    this.callbacks = callbacks;

    this.beaconMesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.45),
      toonMat(0xffd23f, { emissive: 0xffd23f, emissiveIntensity: 0.7 }),
    );
    this.beaconMesh.visible = false;
    this.group.add(this.beaconMesh);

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
      if (child === this.beaconMesh) continue;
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

  private completeQuest(msgEs: string, msgEn: string): void {
    this.clearProps();
    this.beaconMesh.visible = false;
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

  private buildQuestProps(q: DynamicQuest): void {
    this.beaconMesh.visible = true;

    if (q.kind === 'delivery') {
      const y = getTerrainHeight(q.pickupSpot.x, q.pickupSpot.z);
      const crate = new THREE.Group();
      crate.position.set(q.pickupSpot.x, y, q.pickupSpot.z);
      const box = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.9, 1.15), toonMat(0xffd23f));
      box.position.y = 0.45;
      addInkOutline(box, 1.05);
      const lbl = createSignSprite(`${q.qty}x ${q.productEmoji}`, { bg: '#ffffff', width: 170, height: 76, fontSize: 40, worldWidth: 1.6 });
      lbl.position.y = 1.6;
      crate.add(box, lbl);
      this.group.add(crate);
      this.beaconTarget.set(q.pickupSpot.x, y + 2.8, q.pickupSpot.z);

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
            this.beaconTarget.copy(targetV.group.position).add(new THREE.Vector3(0, 3.2, 0));
          }
        },
      });
    } else if (q.kind === 'treasure-hunt') {
      const y = getTerrainHeight(q.targetSpot.x, q.targetSpot.z);
      const xSpot = new THREE.Group();
      xSpot.position.set(q.targetSpot.x, y + 0.08, q.targetSpot.z);
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.0, 0.14, 14), toonMat(0xffd23f));
      const lbl = createSignSprite('❌ ¡Cavar!', { bg: '#ff6b6b', fg: '#ffffff', width: 180, height: 72, fontSize: 36, worldWidth: 1.8 });
      lbl.position.y = 1.35;
      xSpot.add(disc, lbl);
      this.group.add(xSpot);
      this.beaconTarget.set(q.targetSpot.x, y + 2.6, q.targetSpot.z);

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
      const y = getTerrainHeight(q.spot.x, q.spot.z);
      this.beaconTarget.set(q.spot.x, y + 2.8, q.spot.z);
      const chamMat = toonMat(0xedf2f7);
      const cham = new THREE.Mesh(new THREE.SphereGeometry(0.75, 12, 10), chamMat);
      cham.scale.set(1.3, 0.9, 0.85);
      cham.position.set(q.spot.x, y + 0.72, q.spot.z);
      addInkOutline(cham, 1.06);
      const lbl = createSignSprite(`🦎 ${COLORS[q.targetColor].name.es}`, { bg: '#bdf5d2', fg: '#17734b', width: 220, height: 70, fontSize: 34, worldWidth: 2.0 });
      lbl.position.set(q.spot.x, y + 2.0, q.spot.z);
      this.group.add(cham, lbl);

      q.availablePots.forEach((potId, idx) => {
        const px = q.spot.x + (idx - (q.availablePots.length - 1) / 2) * 1.9;
        const pz = q.spot.z + 1.8;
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
      const y = getTerrainHeight(q.spot.x, q.spot.z);
      this.beaconTarget.set(q.spot.x, y + 2.8, q.spot.z);
      const seqLabel = createSignSprite(q.sequence.map((n) => (n === null ? '?' : String(n))).join(' · '), {
        bg: '#fffaf0',
        fg: '#1f1b3d',
        width: 280,
        height: 76,
        fontSize: 38,
        worldWidth: 2.8,
      });
      seqLabel.position.set(q.spot.x, y + 2.0, q.spot.z);
      this.group.add(seqLabel);

      q.choices.forEach((choice, idx) => {
        const sx = q.spot.x + (idx - (q.choices.length - 1) / 2) * 1.9;
        const sz = q.spot.z + 1.5;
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
      const y = getTerrainHeight(q.spot.x, q.spot.z);
      this.beaconTarget.set(q.spot.x, y + 2.8, q.spot.z);
      const signBadge = createSignSprite(q.wordEmoji, { bg: '#ffd23f', width: 140, height: 140, shape: 'circle', fontSize: 80, worldWidth: 1.5 });
      signBadge.position.set(q.spot.x, y + 2.3, q.spot.z);
      this.group.add(signBadge);

      q.scrambledLetters.forEach((letter, idx) => {
        const a = (idx / q.scrambledLetters.length) * Math.PI * 2;
        const lx = q.spot.x + Math.cos(a) * 2.4;
        const lz = q.spot.z + Math.sin(a) * 2.4;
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
      if (v) this.beaconTarget.copy(v.group.position).add(new THREE.Vector3(0, 3.4, 0));
    }

    if (this.beaconMesh.visible) {
      this.beaconMesh.position.set(
        this.beaconTarget.x,
        this.beaconTarget.y + Math.sin(elapsed * 3.8) * 0.3,
        this.beaconTarget.z,
      );
      this.beaconMesh.rotation.y = elapsed * 2.2;
    }
  }
}
