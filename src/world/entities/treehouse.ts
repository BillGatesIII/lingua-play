import * as THREE from 'three';
import type { Progress } from '../../shared/storage';
import { LANDMARK_PADS, type CollisionWorld } from '../engine/terrain';
import { addInkOutline, createBlobShadow, createSignSprite, toonMat } from '../engine/toonMaterials';

export class TreehouseBase {
  readonly group = new THREE.Group();
  readonly mirrorObject = new THREE.Group();
  readonly hammockObject = new THREE.Group();
  readonly ladderObject = new THREE.Group();
  readonly slideObject = new THREE.Group();
  readonly mirrorStandPos: THREE.Vector3;
  readonly hammockPos: THREE.Vector3;
  readonly deckY: number;
  readonly deckStandPos: THREE.Vector3;
  readonly ladderBottomPos: THREE.Vector3;
  readonly slideTopPos: THREE.Vector3;
  readonly slideBottomPos: THREE.Vector3;
  readonly lookoutCameraPos: THREE.Vector3;
  readonly lookoutLookAt: THREE.Vector3;
  readonly deckMinX: number;
  readonly deckMaxX: number;
  readonly deckMinZ: number;
  readonly deckMaxZ: number;

  private readonly trophySlots: Record<string, THREE.Group> = {};
  private readonly trophySlotList: THREE.Group[] = [];
  private readonly flags: THREE.Mesh[] = [];
  private readonly slideCurveLocal: THREE.CatmullRomCurve3;
  private readonly padPos: THREE.Vector3;

  constructor(collisions: CollisionWorld) {
    const pad = LANDMARK_PADS.treehouse;
    this.padPos = new THREE.Vector3(pad.x, pad.height, pad.z);
    this.group.position.copy(this.padPos);
    this.deckY = pad.height + 3.42;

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

    // Interactive Wooden Ladder
    for (const side of [-0.55, 0.55]) {
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 3.4, 6), toonMat(0x9a6539));
      rail.position.set(side, 1.65, 1.55);
      rail.rotation.x = -0.22;
      rail.castShadow = true;
      this.ladderObject.add(rail);
    }
    for (let r = 0; r < 5; r++) {
      const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.15, 6), toonMat(0xf5a800));
      rung.rotation.z = Math.PI / 2;
      rung.position.set(0, 0.6 + r * 0.58, 1.85 - r * 0.13);
      rung.castShadow = true;
      this.ladderObject.add(rung);
    }
    // Generous invisible hitbox for easy kid-friendly clicking
    const ladderHit = new THREE.Mesh(
      new THREE.BoxGeometry(1.75, 3.4, 1.2),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
    );
    ladderHit.position.set(0, 1.7, 1.65);
    this.ladderObject.add(ladderHit);
    const ladderSign = createSignSprite('🪜 Subir', {
      bg: '#fffaf0',
      fg: '#1f1b3d',
      border: '#1f1b3d',
      width: 196,
      height: 64,
      fontSize: 32,
      worldWidth: 1.8,
    });
    ladderSign.position.set(0, 2.55, 2.35);
    this.ladderObject.add(ladderSign);
    this.group.add(this.ladderObject);
    collisions.addCircle(pad.x, pad.z + 1.65, 0.65);

    // Bright cheerful 3D Wooden Slide (Tobogán) descending from right-front edge of deck
    this.slideCurveLocal = new THREE.CatmullRomCurve3([
      new THREE.Vector3(1.9, 3.34, 1.15),
      new THREE.Vector3(2.0, 3.04, 1.88),
      new THREE.Vector3(2.18, 1.8, 3.12),
      new THREE.Vector3(2.32, 0.56, 4.18),
      new THREE.Vector3(2.4, 0.16, 4.88),
    ]);

    const chuteMat = toonMat(0xffd23f);
    const railMat = toonMat(0xff6b6b);
    const supportMat = toonMat(0x8d5b34);
    const segCount = 16;
    const up = new THREE.Vector3(0, 1, 0);
    const basis = new THREE.Matrix4();
    for (let i = 0; i < segCount; i++) {
      const t0 = i / segCount;
      const t1 = (i + 1) / segCount;
      const p0 = this.slideCurveLocal.getPoint(t0);
      const p1 = this.slideCurveLocal.getPoint(t1);
      const mid = p0.clone().add(p1).multiplyScalar(0.5);
      const segLen = p0.distanceTo(p1) * 1.18;
      const forward = p1.clone().sub(p0).normalize();
      const side = new THREE.Vector3().crossVectors(up, forward).normalize();
      const plankUp = new THREE.Vector3().crossVectors(forward, side).normalize();
      basis.makeBasis(side, plankUp, forward);
      const plank = new THREE.Mesh(
        new THREE.BoxGeometry(0.92, 0.12, segLen),
        i % 2 === 0 ? chuteMat : toonMat(0xf5b700),
      );
      plank.position.copy(mid);
      plank.quaternion.setFromRotationMatrix(basis);
      plank.castShadow = true;
      plank.receiveShadow = true;
      this.slideObject.add(plank);
    }

    // Smooth coral side rails along both edges of the chute
    const leftPts: THREE.Vector3[] = [];
    const rightPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 14; i++) {
      const t = i / 14;
      const pt = this.slideCurveLocal.getPoint(t);
      const tan = this.slideCurveLocal.getTangent(t).normalize();
      const side = new THREE.Vector3().crossVectors(up, tan).normalize();
      leftPts.push(pt.clone().addScaledVector(side, -0.5).add(new THREE.Vector3(0, 0.18, 0)));
      rightPts.push(pt.clone().addScaledVector(side, 0.5).add(new THREE.Vector3(0, 0.18, 0)));
    }
    const leftRail = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(leftPts), 24, 0.095, 7, false),
      railMat,
    );
    const rightRail = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rightPts), 24, 0.095, 7, false),
      railMat,
    );
    leftRail.castShadow = true;
    rightRail.castShadow = true;
    addInkOutline(leftRail, 1.06);
    addInkOutline(rightRail, 1.06);
    this.slideObject.add(leftRail, rightRail);

    // Grounded wooden support legs beneath the top half of the slide
    for (const sx of [-0.42, 0.42]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 2.85, 6), supportMat);
      leg.position.set(2.04 + sx, 1.425, 2.25);
      leg.castShadow = true;
      this.slideObject.add(leg);
    }
    collisions.addCircle(pad.x + 2.0, pad.z + 2.2, 0.85);
    collisions.addCircle(pad.x + 2.15, pad.z + 3.4, 0.75);
    // Soft shadow under the slide landing
    const slideShadow = createBlobShadow(0.95);
    slideShadow.position.set(2.4, 0.04, 4.9);
    this.slideObject.add(slideShadow);

    // Generous click hitbox covering the chute
    const slideHit = new THREE.Mesh(
      new THREE.BoxGeometry(1.5, 3.6, 4.3),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
    );
    slideHit.position.set(2.15, 1.75, 3.05);
    this.slideObject.add(slideHit);

    const slideSign = createSignSprite('🛝 Tobogán', {
      bg: '#ff6b6b',
      fg: '#ffffff',
      border: '#1f1b3d',
      width: 224,
      height: 68,
      fontSize: 32,
      worldWidth: 2.05,
    });
    slideSign.position.set(2.4, 1.65, 4.65);
    this.slideObject.add(slideSign);
    this.group.add(this.slideObject);

    // Key world-space positions for climbing, sliding, standing, and lookout framing
    this.deckStandPos = new THREE.Vector3(pad.x, this.deckY, pad.z + 0.95);
    this.ladderBottomPos = new THREE.Vector3(pad.x, pad.height, pad.z + 3.2);
    this.slideTopPos = new THREE.Vector3(pad.x + 1.9, this.deckY, pad.z + 1.15);
    this.slideBottomPos = new THREE.Vector3(pad.x + 2.4, pad.height, pad.z + 5.15);
    this.lookoutCameraPos = new THREE.Vector3(pad.x - 1.1, pad.height + 6.3, pad.z + 9.4);
    this.lookoutLookAt = new THREE.Vector3(pad.x + 0.25, pad.height + 4.15, pad.z + 0.35);
    this.deckMinX = pad.x - 1.95;
    this.deckMaxX = pad.x + 1.95;
    this.deckMinZ = pad.z + 0.55;
    this.deckMaxZ = pad.z + 1.45;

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

    // Cozy outdoor Hammock (for screen-free break invitations!)
    this.hammockObject.position.set(4.4, 0, 2.6);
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
    collisions.addCircle(pad.x + 4.4, pad.z + 2.6, 1.0);
    this.hammockPos = new THREE.Vector3(pad.x + 4.4, pad.height, pad.z + 2.6);

    // 12 Physical Trophy pedestals ringing the front & sides of Mi Refugio deck (all spaced >= 0.92 & camera-visible)
    const trophyConfigs: { key: string; x: number; z: number; color: number; shape: string }[] = [
      { key: 'market', x: -2.52, z: 1.28, color: 0xffd23f, shape: 'crate' },
      { key: 'compass', x: -1.6, z: 1.52, color: 0x0e7490, shape: 'chest' },
      { key: 'colors', x: -1.38, z: 0.6, color: 0x5b3df5, shape: 'palette' },
      { key: 'recipe', x: 0.95, z: 1.52, color: 0xff6b6b, shape: 'pot' },
      { key: 'station', x: -2.52, z: -2.4, color: 0x0e7490, shape: 'train' },
      { key: 'detective', x: 2.52, z: 0.6, color: 0xf5a800, shape: 'lens' },
      { key: 'words', x: -2.52, z: -0.56, color: 0x6d28d9, shape: 'book' },
      { key: 'garden', x: 2.52, z: -0.32, color: 0xff9ecb, shape: 'flower' },
      { key: 'melody', x: -2.52, z: -1.48, color: 0x2ec4b6, shape: 'shell' },
      { key: 'balance', x: 2.52, z: -1.24, color: 0xf5a800, shape: 'scale' },
      { key: 'stars', x: 1.18, z: 0.6, color: 0x7c5cff, shape: 'star' },
      { key: 'mosaic', x: -2.52, z: 0.36, color: 0xff7eb6, shape: 'tile' },
    ];

    for (const cfg of trophyConfigs) {
      const slot = new THREE.Group();
      slot.position.set(cfg.x, 3.55, cfg.z);
      const trophy = new THREE.Mesh(
        cfg.shape === 'flower'
          ? new THREE.DodecahedronGeometry(0.26)
          : cfg.shape === 'train' || cfg.shape === 'tile'
            ? new THREE.BoxGeometry(0.42, 0.32, 0.28)
            : cfg.shape === 'shell'
              ? new THREE.ConeGeometry(0.24, 0.42, 8)
              : cfg.shape === 'scale'
                ? new THREE.TorusGeometry(0.2, 0.08, 6, 12)
                : cfg.shape === 'star'
                  ? new THREE.OctahedronGeometry(0.26)
                  : new THREE.CylinderGeometry(0.21, 0.25, 0.36, 8),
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
      this.trophySlotList.push(slot);
      this.group.add(slot);
    }
  }

  getSlidePoint(t: number, out = new THREE.Vector3()): THREE.Vector3 {
    const clamped = Math.max(0, Math.min(1, t));
    this.slideCurveLocal.getPoint(clamped, out);
    return out.add(this.padPos);
  }

  getSlideTangent(t: number, out = new THREE.Vector3()): THREE.Vector3 {
    const clamped = Math.max(0, Math.min(1, t));
    return this.slideCurveLocal.getTangent(clamped, out);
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
      melody: progress.melody.badges.length,
      balance: progress.balance.badges.length,
      stars: progress.stars.badges.length,
      mosaic: progress.mosaic.badges.length,
    };
    for (const [key, count] of Object.entries(counts)) {
      const slot = this.trophySlots[key];
      if (!slot) continue;
      slot.visible = count > 0;
      const scale = Math.min(1.22, 0.85 + count * 0.08);
      slot.scale.setScalar(scale);
    }
  }

  update(elapsed: number): void {
    this.flags.forEach((f, idx) => {
      f.rotation.x = Math.sin(elapsed * 2.5 + idx * 0.8) * 0.14;
    });
    for (let idx = 0; idx < this.trophySlotList.length; idx++) {
      const slot = this.trophySlotList[idx];
      if (slot.visible) {
        slot.rotation.y = elapsed * 0.9 + idx;
      }
    }
  }
}
