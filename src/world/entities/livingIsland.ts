import * as THREE from 'three';
import { playSfx } from '../../shared/sfx';
import { getRailwayPoints, getTerrainHeight, LANDMARK_PADS, type CollisionWorld } from '../engine/terrain';
import { addInkOutline, createBlobShadow, createSignSprite, INK_COLOR, toonMat } from '../engine/toonMaterials';

export interface RoamingVillager {
  id: string;
  name: string;
  emoji: string;
  group: THREE.Group;
  hat: 'cap' | 'crown' | 'none';
  glasses: boolean;
  badge: number;
  waypoints: THREE.Vector3[];
  targetIdx: number;
  pauseTimer: number;
  speed: number;
  lookTarget: THREE.Vector3 | null;
}

interface PuffParticle {
  mesh: THREE.Mesh;
  active: boolean;
  age: number;
  maxAge: number;
  vx: number;
  vz: number;
}

function buildAnimalMesh(bodyColor: number, earColor: number, hat: 'cap' | 'crown' | 'none', glasses: boolean): THREE.Group {
  const g = new THREE.Group();
  g.add(createBlobShadow(0.65));

  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.38, 0.44, 6, 10), toonMat(bodyColor));
  body.position.y = 0.72;
  body.castShadow = true;
  addInkOutline(body, 1.05);
  g.add(body);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), toonMat(bodyColor));
  head.position.y = 1.48;
  head.castShadow = true;
  addInkOutline(head, 1.05);
  g.add(head);

  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.3, 6), toonMat(earColor));
    ear.position.set(side * 0.28, 1.84, 0);
    ear.rotation.z = -side * 0.22;
    g.add(ear);

    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.055, 6, 6), toonMat(INK_COLOR));
    eye.position.set(side * 0.14, 1.5, 0.38);
    g.add(eye);
  }

  const snout = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 8), toonMat(0xfffaf0));
  snout.position.set(0, 1.38, 0.39);
  g.add(snout);

  if (glasses) {
    for (const side of [-1, 1]) {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.02, 6, 10), toonMat(INK_COLOR));
      rim.position.set(side * 0.14, 1.5, 0.42);
      g.add(rim);
    }
  }
  if (hat === 'cap') {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.36, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), toonMat(0xff6b6b));
    cap.position.y = 1.72;
    const brim = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.06, 0.3), toonMat(0xff6b6b));
    brim.position.set(0, 1.73, 0.32);
    g.add(cap, brim);
  } else if (hat === 'crown') {
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.22, 0.28, 6), toonMat(0xffd23f));
    crown.position.y = 1.9;
    g.add(crown);
  }
  return g;
}

export class LivingIsland {
  readonly group = new THREE.Group();
  readonly villagers: RoamingVillager[] = [];
  readonly trainCurve: THREE.CatmullRomCurve3;
  readonly trainGroup = new THREE.Group();

  private trainT = 0.02;
  private trainSpeed = 0.024;
  private trainMode: 'loop' | 'docking' | 'parked' | 'departing' = 'loop';
  private readonly trainCurveLength: number;
  private trainBrakeFactor = 1;
  private trainWaitingForPlayer = false;
  private trainTootCooldown = 0;
  private smokeTimer = 0;
  private readonly smokePuffs: PuffParticle[] = [];
  private readonly butterflies: { mesh: THREE.Group; base: THREE.Vector3; phase: number }[] = [];
  private readonly clouds: { mesh: THREE.Group; speed: number; radius: number; angle: number }[] = [];
  private readonly bobbingBoats: { mesh: THREE.Group; baseY: number; phase: number }[] = [];
  private readonly collisions?: CollisionWorld;
  private readonly trainPt = new THREE.Vector3();
  private readonly trainTan = new THREE.Vector3();
  private readonly trainSamplePt = new THREE.Vector3();
  private readonly trainBodyCircles = [
    { x: 0, z: 0, y: 0, radius: 1.25 },
    { x: 0, z: 0, y: 0, radius: 1.15 },
    { x: 0, z: 0, y: 0, radius: 1.15 },
  ];

  constructor(collisions?: CollisionWorld) {
    this.collisions = collisions;
    // 1. Scenic looping miniature railway track from shared terrain corridor
    const pts = getRailwayPoints();
    this.trainCurve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.45);
    this.trainCurveLength = Math.max(1, this.trainCurve.getLength());
    this.syncTrainTransform();

    // Two parallel steel rails offset +/- 0.42 perpendicular to curve tangent
    const railSamples = 144;
    const leftPts: THREE.Vector3[] = [];
    const rightPts: THREE.Vector3[] = [];
    const up = new THREE.Vector3(0, 1, 0);
    const side = new THREE.Vector3();
    for (let i = 0; i < railSamples; i++) {
      const t = i / railSamples;
      const p = this.trainCurve.getPointAt(t);
      const tan = this.trainCurve.getTangentAt(t);
      side.crossVectors(up, tan).normalize();
      leftPts.push(p.clone().addScaledVector(side, -0.42));
      rightPts.push(p.clone().addScaledVector(side, 0.42));
    }
    const steelMat = toonMat(0x5d577e);
    const leftCurve = new THREE.CatmullRomCurve3(leftPts, true, 'catmullrom', 0.4);
    const rightCurve = new THREE.CatmullRomCurve3(rightPts, true, 'catmullrom', 0.4);
    const leftRail = new THREE.Mesh(new THREE.TubeGeometry(leftCurve, 160, 0.065, 5, true), steelMat);
    const rightRail = new THREE.Mesh(new THREE.TubeGeometry(rightCurve, 160, 0.065, 5, true), steelMat);
    leftRail.receiveShadow = true;
    rightRail.receiveShadow = true;
    this.group.add(leftRail, rightRail);

    const sleeperMat = toonMat(0x8d5b34);
    const sleeperGeo = new THREE.BoxGeometry(1.48, 0.14, 0.28);
    const sleeperCount = 128;
    for (let i = 0; i < sleeperCount; i++) {
      const t = i / sleeperCount;
      const p = this.trainCurve.getPointAt(t);
      const tan = this.trainCurve.getTangentAt(t);
      const sleeper = new THREE.Mesh(sleeperGeo, sleeperMat);
      sleeper.position.set(p.x, p.y - 0.12, p.z);
      sleeper.lookAt(p.x + tan.x, p.y - 0.12, p.z + tan.z);
      this.group.add(sleeper);
    }

    // Build chunky colorful locomotive + 2 carriages
    const loco = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.45, 2.7), toonMat(0x1f1b3d));
    base.position.y = 0.45;
    const boiler = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 1.5, 10), toonMat(0xff6b6b));
    boiler.rotation.x = Math.PI / 2;
    boiler.position.set(0, 1.0, 0.45);
    boiler.castShadow = true;
    addInkOutline(boiler, 1.04);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.32, 1.35, 1.15), toonMat(0xffd23f));
    cab.position.set(0, 1.3, -0.75);
    cab.castShadow = true;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.18, 1.35), toonMat(0x0e7490));
    roof.position.set(0, 2.02, -0.75);
    const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.16, 0.65, 8), toonMat(0x1f1b3d));
    chimney.position.set(0, 1.65, 0.9);
    loco.add(base, boiler, cab, roof, chimney);

    const carColors = [0x5b3df5, 0x2f9e44];
    for (let c = 0; c < 2; c++) {
      const car = new THREE.Mesh(new THREE.BoxGeometry(1.26, 1.08, 2.0), toonMat(carColors[c]));
      car.position.set(0, 1.0, -2.85 - c * 2.35);
      car.castShadow = true;
      addInkOutline(car, 1.04);
      const carRoof = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.16, 2.1), toonMat(0xfffaf0));
      carRoof.position.set(0, 1.6, -2.85 - c * 2.35);
      loco.add(car, carRoof);
    }
    this.trainGroup.add(loco);
    this.group.add(this.trainGroup);

    // Fixed pool of reusable smoke puffs to avoid per-second GPU churn
    const puffGeo = new THREE.SphereGeometry(0.32, 7, 7);
    for (let i = 0; i < 16; i++) {
      const mesh = new THREE.Mesh(
        puffGeo,
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 }),
      );
      mesh.visible = false;
      this.group.add(mesh);
      this.smokePuffs.push({ mesh, active: false, age: 0, maxAge: 1.5, vx: 0, vz: 0 });
    }

    // 2. Cute roaming villagers around Plaza & paths
    const villagerDefs: {
      id: string;
      name: string;
      emoji: string;
      body: number;
      ear: number;
      hat: 'cap' | 'crown' | 'none';
      glasses: boolean;
      badge: number;
      pts: [number, number][];
    }[] = [
      { id: 'v-fox', name: 'Alba', emoji: '🦊', body: 0xf58220, ear: 0xffd23f, hat: 'cap', glasses: false, badge: 2, pts: [[-9.5, 2.5], [-13, 6], [-8, 10]] },
      { id: 'v-bear', name: 'Mateo', emoji: '🐻', body: 0x8d5b34, ear: 0x5d3a23, hat: 'none', glasses: true, badge: 3, pts: [[9.5, 3], [14, 2.5], [10, 9]] },
      { id: 'v-frog', name: 'Bruno', emoji: '🐸', body: 0x2f9e44, ear: 0x52c46c, hat: 'crown', glasses: false, badge: 4, pts: [[5, 11], [11.5, 12.5], [8, 15.5]] },
      { id: 'v-cat', name: 'Mishi', emoji: '🐱', body: 0xff9ecb, ear: 0xff6b9e, hat: 'none', glasses: false, badge: 5, pts: [[-11, -3], [-16, 1.5], [-14, -10.5]] },
      { id: 'v-penguin', name: 'Leo', emoji: '🐧', body: 0x3b4d7a, ear: 0xfffaf0, hat: 'cap', glasses: true, badge: 6, pts: [[-6, 12], [-1, 15], [4, 12]] },
      { id: 'v-rabbit', name: 'Nico', emoji: '🐰', body: 0xe6e0f8, ear: 0xff9ecb, hat: 'crown', glasses: true, badge: 7, pts: [[11, -5.5], [17.5, -2], [13.5, 5.5]] },
    ];

    for (const def of villagerDefs) {
      const g = buildAnimalMesh(def.body, def.ear, def.hat, def.glasses);
      const badgeSprite = createSignSprite(`${def.emoji} #${def.badge}`, {
        bg: '#fffaf0',
        fg: '#1f1b3d',
        width: 148,
        height: 56,
        fontSize: 30,
        worldWidth: 1.25,
      });
      badgeSprite.position.y = 2.45;
      g.add(badgeSprite);

      const waypoints = def.pts.map(([x, z]) => new THREE.Vector3(x, getTerrainHeight(x, z), z));
      g.position.copy(waypoints[0]);
      this.group.add(g);
      this.villagers.push({
        id: def.id,
        name: def.name,
        emoji: def.emoji,
        group: g,
        hat: def.hat,
        glasses: def.glasses,
        badge: def.badge,
        waypoints,
        targetIdx: 1,
        pauseTimer: Math.random() * 2,
        speed: 1.6 + Math.random() * 0.5,
        lookTarget: null,
      });
    }

    // 3. Butterflies fluttering around Bloom Garden
    const gPad = LANDMARK_PADS.garden;
    const bfColors = [0xffd23f, 0xff9ecb, 0xbdeff7, 0xff6b6b];
    for (let i = 0; i < 8; i++) {
      const bf = new THREE.Group();
      const wingMat = toonMat(bfColors[i % bfColors.length], { side: THREE.DoubleSide });
      const lw = new THREE.Mesh(new THREE.CircleGeometry(0.22, 6), wingMat);
      lw.position.x = -0.18;
      const rw = new THREE.Mesh(new THREE.CircleGeometry(0.22, 6), wingMat);
      rw.position.x = 0.18;
      bf.add(lw, rw);
      const base = new THREE.Vector3(
        gPad.x + (Math.random() - 0.5) * 16,
        gPad.height + 1.8 + Math.random() * 1.6,
        gPad.z + (Math.random() - 0.5) * 16,
      );
      bf.position.copy(base);
      this.group.add(bf);
      this.butterflies.push({ mesh: bf, base, phase: i * 1.1 });
    }

    // 4. Stylized drifting puff clouds
    const cloudMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92 });
    for (let i = 0; i < 9; i++) {
      const cloud = new THREE.Group();
      const puffs: [number, number, number, number][] = [
        [0, 0, 0, 2.2],
        [-2.0, -0.35, 0.2, 1.6],
        [2.1, -0.25, -0.1, 1.75],
      ];
      for (const [px, py, pz, r] of puffs) {
        const m = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 8), cloudMat);
        m.position.set(px, py, pz);
        m.scale.y = 0.68;
        cloud.add(m);
      }
      const radius = 42 + (i % 3) * 18;
      const angle = (i / 9) * Math.PI * 2;
      cloud.position.set(Math.cos(angle) * radius, 27 + (i % 3) * 4, Math.sin(angle) * radius);
      this.group.add(cloud);
      this.clouds.push({ mesh: cloud, speed: 0.015 + (i % 3) * 0.008, radius, angle });
    }

    // 5. Distant bobbing sailboats
    const boatSpots: [number, number][] = [[-40, 68], [42, 66], [76, -20]];
    boatSpots.forEach(([bx, bz], idx) => {
      const boat = new THREE.Group();
      const hull = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.55, 3.2), toonMat(0xc98e4c));
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 3.2, 6), toonMat(0x8d5b34));
      mast.position.y = 1.6;
      const sail = new THREE.Mesh(new THREE.ConeGeometry(1.15, 2.2, 3), toonMat(idx % 2 === 0 ? 0xfffaf0 : 0xffd23f));
      sail.position.set(0.3, 1.85, 0.15);
      sail.rotation.y = Math.PI / 2;
      boat.add(hull, mast, sail);
      boat.position.set(bx, 0.2, bz);
      this.group.add(boat);
      this.bobbingBoats.push({ mesh: boat, baseY: 0.2, phase: idx * 2.1 });
    });
  }

  /** Called by Train Station 3D game to park the live train at the platform. */
  parkTrainAtStation(): void {
    this.trainMode = 'docking';
  }

  /** Called by Train Station 3D game when the player dispatches the train on time! */
  dispatchTrain(): void {
    this.trainMode = 'departing';
    this.trainSpeed = 0.055;
  }

  /** Playful temporary speed burst when the player blows the island whistle in free-roam loop mode. */
  whistleBoost(): void {
    if (this.trainMode === 'loop' || this.trainMode === 'parked') {
      this.trainMode = 'loop';
      this.trainSpeed = 0.044;
    }
  }

  resumeLoop(): void {
    this.trainMode = 'loop';
    this.trainSpeed = 0.024;
  }

  /** True when the train is politely waiting for the player to clear the rails ahead. */
  isTrainWaitingForPlayer(): boolean {
    return this.trainWaitingForPlayer;
  }

  private syncTrainTransform(): void {
    this.trainCurve.getPointAt(this.trainT, this.trainPt);
    this.trainCurve.getTangentAt(this.trainT, this.trainTan);
    this.trainGroup.position.copy(this.trainPt);
    this.trainGroup.lookAt(
      this.trainPt.x + this.trainTan.x,
      this.trainPt.y + this.trainTan.y,
      this.trainPt.z + this.trainTan.z,
    );
    const offsets = [0, -2.85, -5.2];
    for (let i = 0; i < offsets.length; i++) {
      const c = this.trainBodyCircles[i];
      c.x = this.trainPt.x + this.trainTan.x * offsets[i];
      c.z = this.trainPt.z + this.trainTan.z * offsets[i];
      c.y = this.trainPt.y + this.trainTan.y * offsets[i];
    }
  }

  private isPlayerBlockingTrack(playerPos: THREE.Vector3, dir: 1 | -1 = 1): boolean {
    const lookAheadDists = dir === 1 ? [1.4, 2.8, 4.2, 5.6] : [-6.6, -7.8, -9.0];
    for (const dist of lookAheadDists) {
      const sampleT = ((this.trainT + dist / this.trainCurveLength) % 1 + 1) % 1;
      this.trainCurve.getPointAt(sampleT, this.trainSamplePt);
      if (playerPos.y > this.trainSamplePt.y + 2.15) continue;
      const d = Math.hypot(playerPos.x - this.trainSamplePt.x, playerPos.z - this.trainSamplePt.z);
      if (d < 1.95) return true;
    }
    return false;
  }

  /** Gently keeps the player from walking through the locomotive or carriages while rails remain freely crossable. */
  resolvePlayerTrainCollision(
    x: number,
    z: number,
    y: number,
    playerRadius = 0.72,
  ): { x: number; z: number; collided: boolean } {
    let nx = x;
    let nz = z;
    let collided = false;
    for (const c of this.trainBodyCircles) {
      if (y > c.y + 1.95) continue;
      const dx = nx - c.x;
      const dz = nz - c.z;
      const minDist = c.radius + playerRadius;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist) {
        const dist = Math.sqrt(distSq);
        if (dist > 0.001) {
          nx = c.x + (dx / dist) * minDist;
          nz = c.z + (dz / dist) * minDist;
        } else {
          // Push sideways off the track if somehow right on top of the center
          const tanLen = Math.hypot(this.trainTan.x, this.trainTan.z) || 1;
          nx = c.x - (this.trainTan.z / tanLen) * minDist;
          nz = c.z + (this.trainTan.x / tanLen) * minDist;
        }
        collided = true;
      }
    }
    return { x: nx, z: nz, collided };
  }

  update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    reducedMotion = false,
    checkPlayerSafety = true,
    allowTootSfx = true,
  ): void {
    // Move train along curve, politely braking if the player is standing on the rails ahead
    if (this.trainTootCooldown > 0) {
      this.trainTootCooldown = Math.max(0, this.trainTootCooldown - dt);
    }

    const dockingDiff = this.trainMode === 'docking'
      ? (((0.0 - this.trainT + 1.5) % 1) - 0.5)
      : 0;
    const travelDir: 1 | -1 = this.trainMode === 'docking' && dockingDiff < 0 ? -1 : 1;

    const playerAhead = !reducedMotion
      && checkPlayerSafety
      && (this.trainMode === 'loop' || this.trainMode === 'departing' || this.trainMode === 'docking')
      && this.isPlayerBlockingTrack(playerPos, travelDir);

    if (playerAhead) {
      if (!this.trainWaitingForPlayer && this.trainTootCooldown <= 0) {
        if (allowTootSfx) playSfx('toot');
        this.trainTootCooldown = 3.5;
        this.smokeTimer = 0;
      }
      this.trainWaitingForPlayer = true;
      const brakeRate = this.trainMode === 'loop' ? 6.5 : 10.0;
      this.trainBrakeFactor = Math.max(0, this.trainBrakeFactor - dt * brakeRate);
    } else {
      this.trainWaitingForPlayer = false;
      this.trainBrakeFactor = Math.min(1, this.trainBrakeFactor + dt * 2.4);
    }

    const trainDt = reducedMotion ? 0 : dt;
    if (this.trainMode === 'docking') {
      if (reducedMotion) {
        this.trainT = 0;
        this.trainMode = 'parked';
      } else if (Math.abs(dockingDiff) < 0.012) {
        this.trainT = 0;
        this.trainMode = 'parked';
      } else {
        this.trainT = (this.trainT + Math.sign(dockingDiff) * Math.min(Math.abs(dockingDiff), 0.06 * this.trainBrakeFactor * dt) + 1) % 1;
      }
    } else if (this.trainMode === 'departing') {
      this.trainT = (this.trainT + this.trainSpeed * this.trainBrakeFactor * trainDt) % 1;
      if (!playerAhead) {
        this.trainSpeed = Math.max(0.024, this.trainSpeed - 0.01 * dt);
      }
      if (this.trainT > 0.16 && this.trainT < 0.25) {
        this.trainMode = 'docking';
      }
    } else if (this.trainMode === 'loop') {
      this.trainT = (this.trainT + this.trainSpeed * this.trainBrakeFactor * trainDt) % 1;
      if (!playerAhead && this.trainSpeed > 0.024) {
        this.trainSpeed = Math.max(0.024, this.trainSpeed - 0.008 * dt);
      }
    }

    this.syncTrainTransform();

    // Rising toon smoke puffs (reusing fixed pool)
    if (!reducedMotion) {
      this.smokeTimer -= dt;
      if (this.smokeTimer <= 0 && (this.trainMode !== 'parked' || Math.random() < 0.35)) {
        this.smokeTimer = this.trainMode === 'departing' ? 0.12 : 0.28;
        const slot = this.smokePuffs.find((p) => !p.active);
        if (slot) {
          slot.active = true;
          slot.age = 0;
          slot.maxAge = 1.5;
          slot.vx = (Math.random() - 0.5) * 0.4;
          slot.vz = (Math.random() - 0.5) * 0.4;
          slot.mesh.position.set(
            this.trainPt.x + this.trainTan.x * 0.9,
            this.trainPt.y + 2.15,
            this.trainPt.z + this.trainTan.z * 0.9,
          );
          slot.mesh.scale.setScalar(1);
          (slot.mesh.material as THREE.MeshBasicMaterial).opacity = 0.85;
          slot.mesh.visible = true;
        }
      }
    }
    for (const sp of this.smokePuffs) {
      if (!sp.active) continue;
      if (reducedMotion) {
        sp.active = false;
        sp.mesh.visible = false;
        continue;
      }
      sp.age += dt;
      if (sp.age >= sp.maxAge) {
        sp.active = false;
        sp.mesh.visible = false;
      } else {
        const k = sp.age / sp.maxAge;
        sp.mesh.position.y += dt * 1.8;
        sp.mesh.position.x += sp.vx * dt;
        sp.mesh.position.z += sp.vz * dt;
        sp.mesh.scale.setScalar(1 + k * 1.8);
        (sp.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.8;
      }
    }

    // Roaming villagers
    for (const v of this.villagers) {
      const distToPlayer = v.group.position.distanceTo(playerPos);
      if (distToPlayer < 4.2) {
        v.group.lookAt(playerPos.x, v.group.position.y, playerPos.z);
        const hop = reducedMotion ? 0 : Math.abs(Math.sin(elapsed * 5)) * 0.08;
        v.group.position.y = getTerrainHeight(v.group.position.x, v.group.position.z) + hop;
        continue;
      }
      if (reducedMotion) continue;
      if (v.pauseTimer > 0) {
        v.pauseTimer -= dt;
        continue;
      }
      const target = v.waypoints[v.targetIdx];
      const dx = target.x - v.group.position.x;
      const dz = target.z - v.group.position.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.35) {
        v.targetIdx = (v.targetIdx + 1) % v.waypoints.length;
        v.pauseTimer = 1.6 + Math.random() * 2.2;
      } else {
        let nx = v.group.position.x + (dx / d) * v.speed * dt;
        let nz = v.group.position.z + (dz / d) * v.speed * dt;
        if (this.collisions) {
          const resolved = this.collisions.resolveMovement(nx, nz, 0.52);
          nx = resolved.x;
          nz = resolved.z;
        }
        v.group.position.set(nx, getTerrainHeight(nx, nz) + Math.abs(Math.sin(elapsed * 7)) * 0.07, nz);
        v.group.lookAt(target.x, v.group.position.y, target.z);
      }
    }

    if (reducedMotion) return;

    // Butterflies
    for (const b of this.butterflies) {
      b.mesh.position.set(
        b.base.x + Math.sin(elapsed * 1.2 + b.phase) * 2.2,
        b.base.y + Math.sin(elapsed * 2.8 + b.phase * 1.7) * 0.65,
        b.base.z + Math.cos(elapsed * 0.9 + b.phase) * 2.2,
      );
      b.mesh.rotation.y = elapsed * 2 + b.phase;
      const flap = Math.sin(elapsed * 18 + b.phase) * 0.8;
      b.mesh.children[0].rotation.y = flap;
      b.mesh.children[1].rotation.y = -flap;
    }

    // Clouds
    for (const c of this.clouds) {
      c.angle += c.speed * dt;
      c.mesh.position.x = Math.cos(c.angle) * c.radius;
      c.mesh.position.z = Math.sin(c.angle) * c.radius;
    }

    // Boats
    for (const boat of this.bobbingBoats) {
      boat.mesh.position.y = boat.baseY + Math.sin(elapsed * 1.8 + boat.phase) * 0.16;
      boat.mesh.rotation.z = Math.sin(elapsed * 1.3 + boat.phase) * 0.07;
    }
  }
}
