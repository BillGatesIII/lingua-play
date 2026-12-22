import * as THREE from 'three';
import type { Progress } from '../../shared/storage';
import { LANDMARK_PADS, type CollisionWorld } from '../engine/terrain';
import { addInkOutline, createBlobShadow, createSignSprite, toonMat } from '../engine/toonMaterials';

export class TreehouseBase {
  readonly group = new THREE.Group();
  readonly mirrorObject = new THREE.Group();
  readonly hammockObject = new THREE.Group();
  readonly mirrorCameraPos: THREE.Vector3;
  readonly mirrorLookAt: THREE.Vector3;
  readonly mirrorStandPos: THREE.Vector3;

  private readonly trophySlots: Record<string, THREE.Group> = {};
  private readonly flags: THREE.Mesh[] = [];

  constructor(collisions: CollisionWorld) {
    const pad = LANDMARK_PADS.treehouse;
    this.group.position.set(pad.x, pad.height, pad.z);

    // Big friendly tree trunk + canopy
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.55, 5.2, 9), toonMat(0x8d5b34));
    trunk.position.set(0, 2.6, -1.6);
    trunk.castShadow = true;
    this.group.add(trunk);
    collisions.addCircle(pad.x, pad.z - 1.6, 1.6);

    const canopyColors = [0x2f9e44, 0x40c057, 0x17734b];
    const canopyOffsets: [number, number, number, number][] = [
      [0, 6.9, -1.6, 3.1],
      [-2.2, 6.2, -1.0, 2.1],
      [2.2, 6.3, -1.2, 2.1],
    ];
    canopyOffsets.forEach(([ox, oy, oz, r], idx) => {
      const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), toonMat(canopyColors[idx % 3]));
      puff.position.set(ox, oy, oz);
      puff.scale.set(1.1, 0.78, 1.0);
      puff.castShadow = true;
      addInkOutline(puff, 1.03);
      this.group.add(puff);
    });

    // Cozy wooden deck & cabin
    const deck = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.35, 4.4), toonMat(0xc98e4c));
    deck.position.set(0, 3.25, -0.5);
    deck.castShadow = true;
    deck.receiveShadow = true;
    this.group.add(deck);

    const house = new THREE.Mesh(new THREE.BoxGeometry(3.8, 2.1, 2.7), toonMat(0xfffaf0));
    house.position.set(0, 4.45, -1.1);
    house.castShadow = true;
    this.group.add(house);

    const roof = new THREE.Mesh(new THREE.ConeGeometry(3.2, 1.6, 4), toonMat(0xff6b6b));
    roof.position.set(0, 6.2, -1.1);
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    this.group.add(roof);

    // Colorful bunting flags
    const flagColors = [0xffd23f, 0x5b3df5, 0xff6b6b, 0x0e7490, 0x2f9e44];
    for (let i = 0; i < 5; i++) {
      const flag = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.44, 3), toonMat(flagColors[i]));
      flag.rotation.z = Math.PI;
      flag.position.set(-2.0 + i * 1.0, 3.05, 1.72);
      this.flags.push(flag);
      this.group.add(flag);
    }

    // Wooden ladder
    for (const side of [-0.55, 0.55]) {
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 3.4, 6), toonMat(0x9a6539));
      rail.position.set(side, 1.65, 1.55);
      rail.rotation.x = -0.22;
      this.group.add(rail);
    }
    for (let r = 0; r < 5; r++) {
      const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.15, 6), toonMat(0xf5a800));
      rung.rotation.z = Math.PI / 2;
      rung.position.set(0, 0.6 + r * 0.58, 1.85 - r * 0.13);
      this.group.add(rung);
    }

    // Floating label
    const sign = createSignSprite('Mi Refugio 🏡', {
      bg: '#fffaf0',
      fg: '#1f1b3d',
      border: '#1f1b3d',
      width: 280,
      height: 76,
      fontSize: 38,
      worldWidth: 3.1,
    });
    sign.position.set(0, 9.6, -1.2);
    this.group.add(sign);

    // Interactive Wardrobe Mirror (to customize avatar & equip 3D gear!)
    this.mirrorObject.position.set(-3.4, 0, 2.0);
    this.mirrorObject.add(createBlobShadow(1.1));
    const mirrorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.25, 0.22), toonMat(0xffd23f));
    mirrorFrame.position.y = 1.18;
    mirrorFrame.castShadow = true;
    addInkOutline(mirrorFrame, 1.045);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.86, 0.26), toonMat(0xbdeff7, { emissive: 0x38bdf8, emissiveIntensity: 0.2 }));
    glass.position.y = 1.18;
    const mStand = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.18, 0.6), toonMat(0x9a6539));
    mStand.position.y = 0.09;
    const mirrorSign = createSignSprite('🪞 Vestidor', {
      bg: '#ffd23f',
      fg: '#1f1b3d',
      width: 210,
      height: 68,
      fontSize: 34,
      worldWidth: 2.0,
    });
    mirrorSign.position.set(0, 2.75, 0);
    this.mirrorObject.add(mirrorFrame, glass, mStand, mirrorSign);
    this.group.add(this.mirrorObject);
    collisions.addCircle(pad.x - 3.4, pad.z + 2.0, 0.9);

    this.mirrorStandPos = new THREE.Vector3(pad.x - 3.4, pad.height, pad.z + 3.85);
    this.mirrorCameraPos = new THREE.Vector3(pad.x - 1.9, pad.height + 2.15, pad.z + 8.3);
    this.mirrorLookAt = new THREE.Vector3(pad.x - 2.3, pad.height + 1.45, pad.z + 3.6);

    // Cozy outdoor Hammock (for screen-free break invitations!)
    this.hammockObject.position.set(3.6, 0, 2.2);
    for (const side of [-1.2, 1.2]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 1.5, 6), toonMat(0x8d5b34));
      post.position.set(side, 0.75, 0);
      post.castShadow = true;
      this.hammockObject.add(post);
    }
    const cloth = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 2.2, 10, 1, false, 0, Math.PI), toonMat(0xff9ecb, { side: THREE.DoubleSide }));
    cloth.rotation.z = Math.PI / 2;
    cloth.rotation.x = Math.PI;
    cloth.position.y = 0.88;
    const hSign = createSignSprite('🌳 Descanso', {
      bg: '#bdf5d2',
      fg: '#17734b',
      border: '#1f1b3d',
      width: 220,
      height: 68,
      fontSize: 32,
      worldWidth: 1.95,
    });
    hSign.position.set(0, 2.1, 0);
    this.hammockObject.add(cloth, hSign);
    this.group.add(this.hammockObject);
    collisions.addCircle(pad.x + 3.6, pad.z + 2.2, 1.0);

    // 8 Physical Trophy pedestals ringing the front edge of Mi Refugio deck
    const trophyConfigs: { key: string; x: number; z: number; color: number; shape: string }[] = [
      { key: 'market', x: -2.4, z: 0.9, color: 0xffd23f, shape: 'crate' },
      { key: 'compass', x: -1.6, z: 1.3, color: 0x0e7490, shape: 'chest' },
      { key: 'colors', x: -0.8, z: 1.3, color: 0x5b3df5, shape: 'palette' },
      { key: 'recipe', x: 0.8, z: 1.3, color: 0xff6b6b, shape: 'pot' },
      { key: 'station', x: 1.6, z: 1.3, color: 0x0e7490, shape: 'train' },
      { key: 'detective', x: 2.4, z: 0.9, color: 0xf5a800, shape: 'lens' },
      { key: 'words', x: -2.4, z: -0.2, color: 0x6d28d9, shape: 'book' },
      { key: 'garden', x: 2.4, z: -0.2, color: 0xff9ecb, shape: 'flower' },
    ];

    for (const cfg of trophyConfigs) {
      const slot = new THREE.Group();
      slot.position.set(cfg.x, 3.55, cfg.z);
      const trophy = new THREE.Mesh(
        cfg.shape === 'flower'
          ? new THREE.DodecahedronGeometry(0.28)
          : cfg.shape === 'train'
            ? new THREE.BoxGeometry(0.45, 0.34, 0.28)
            : new THREE.CylinderGeometry(0.22, 0.26, 0.38, 8),
        toonMat(cfg.color),
      );
      trophy.position.y = 0.22;
      trophy.castShadow = true;
      addInkOutline(trophy, 1.07);
      const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.14), toonMat(0xffd23f, { emissive: 0xffd23f, emissiveIntensity: 0.3 }));
      star.position.y = 0.56;
      slot.add(trophy, star);
      slot.visible = false;
      this.trophySlots[cfg.key] = slot;
      this.group.add(slot);
    }
  }

  syncTrophies(progress: Progress): void {
    const counts: Record<string, number> = {
      market: progress.market.stickers.length,
      compass: progress.compass.treasures.length,
      colors: progress.colors.colours.length,
      recipe: progress.recipe.dishes.length,
      station: progress.station.stamps.length,
      detective: progress.detective.badges.length,
      words: progress.words.badges.length,
      garden: progress.garden.flowers.length,
    };
    for (const [key, count] of Object.entries(counts)) {
      const slot = this.trophySlots[key];
      if (!slot) continue;
      slot.visible = count > 0;
      const scale = Math.min(1.45, 0.85 + count * 0.12);
      slot.scale.setScalar(scale);
    }
  }

  update(elapsed: number): void {
    this.flags.forEach((f, idx) => {
      f.rotation.x = Math.sin(elapsed * 2.5 + idx * 0.8) * 0.14;
    });
    Object.values(this.trophySlots).forEach((slot, idx) => {
      if (slot.visible) {
        slot.rotation.y = elapsed * 0.9 + idx;
      }
    });
  }
}
