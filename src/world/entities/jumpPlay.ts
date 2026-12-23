import * as THREE from 'three';
import { distToRailway, getTerrainHeight, isNearAnyPadOrPath, type CollisionWorld } from '../engine/terrain';
import { addInkOutline, createBlobShadow, toonMat } from '../engine/toonMaterials';

export interface JumpPlayEvent {
  bounced: boolean;
  launchVelY: number;
  starsCaught: number;
  totalStars: number;
  milestone: boolean;
}

interface BouncyMushroom {
  group: THREE.Group;
  capGroup: THREE.Group;
  x: number;
  z: number;
  groundY: number;
  topY: number;
  bounceAnim: number;
  cooldown: number;
}

interface FloatingStar {
  group: THREE.Group;
  starMesh: THREE.Mesh;
  ringMesh: THREE.Mesh;
  x: number;
  z: number;
  groundY: number;
  baseY: number;
  phase: number;
  collected: boolean;
  respawnTimer: number;
  appearScale: number;
}

interface ConfettiBit {
  mesh: THREE.Mesh;
  active: boolean;
  age: number;
  maxAge: number;
  vx: number;
  vy: number;
  vz: number;
  rotSpeed: number;
}

const STAR_RESPAWN_SECONDS = 8.0;
const MUSHROOM_BOUNCE_VEL = 14.5;
const CONFETTI_COLORS = [0xffd23f, 0xff6b6b, 0x5b3df5, 0x38bdf8, 0x40c057, 0xff9ecb];

function findClearMeadowSpot(
  preferredX: number,
  preferredZ: number,
  existing: { x: number; z: number }[],
  collisions: CollisionWorld,
  colliderClearance: number,
  minSpacing: number,
  allowOnPath = false,
): { x: number; z: number; y: number } {
  const isClear = (x: number, z: number): boolean => {
    if (!allowOnPath && isNearAnyPadOrPath(x, z, 2.0)) return false;
    if (distToRailway(x, z) < 4.5) return false;
    const y = getTerrainHeight(x, z);
    if (y < 1.2) return false;
    for (const c of collisions.colliders) {
      if (Math.hypot(x - c.x, z - c.z) < c.radius + colliderClearance) return false;
    }
    for (const prev of existing) {
      if (Math.hypot(x - prev.x, z - prev.z) < minSpacing) return false;
    }
    return true;
  };

  if (isClear(preferredX, preferredZ)) {
    return { x: preferredX, z: preferredZ, y: getTerrainHeight(preferredX, preferredZ) };
  }

  for (let r = 1.5; r <= 18; r += 1.5) {
    const steps = 16;
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const x = preferredX + Math.cos(a) * r;
      const z = preferredZ + Math.sin(a) * r;
      if (Math.hypot(x, z) > 39) continue;
      if (isClear(x, z)) {
        return { x, z, y: getTerrainHeight(x, z) };
      }
    }
  }

  // Fallback safe meadow spot near plaza
  return { x: preferredX, z: preferredZ, y: getTerrainHeight(preferredX, preferredZ) };
}

function createMushroomMesh(): { group: THREE.Group; capGroup: THREE.Group } {
  const group = new THREE.Group();
  group.add(createBlobShadow(1.12));

  const stem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.42, 0.56, 0.68, 10),
    toonMat(0xfff4e0),
  );
  stem.position.y = 0.34;
  stem.castShadow = true;
  addInkOutline(stem, 1.06);
  group.add(stem);

  const capGroup = new THREE.Group();
  capGroup.position.y = 0.58;

  const cap = new THREE.Mesh(
    new THREE.SphereGeometry(0.95, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
    toonMat(0xff4d4d),
  );
  cap.scale.set(1.06, 0.72, 1.06);
  cap.castShadow = true;
  addInkOutline(cap, 1.055);
  capGroup.add(cap);

  // Cute white toon spots around the red cap
  const spotMat = toonMat(0xffffff);
  const spotGeo = new THREE.SphereGeometry(0.16, 8, 8);
  const spotCoords: [number, number, number][] = [
    [0, 0.62, 0.0],
    [0.52, 0.44, 0.28],
    [-0.54, 0.42, 0.26],
    [0.14, 0.42, -0.58],
    [-0.4, 0.35, -0.45],
    [0.54, 0.32, -0.34],
  ];
  for (const [sx, sy, sz] of spotCoords) {
    const spot = new THREE.Mesh(spotGeo, spotMat);
    spot.position.set(sx, sy, sz);
    spot.scale.set(1, 0.55, 1);
    spot.lookAt(sx * 2, sy * 2 + 0.1, sz * 2);
    capGroup.add(spot);
  }

  group.add(capGroup);
  return { group, capGroup };
}

function createStarMesh(
  starGeo: THREE.BufferGeometry,
  starMat: THREE.Material,
  ringGeo: THREE.BufferGeometry,
  ringMat: THREE.Material,
): { group: THREE.Group; starMesh: THREE.Mesh; ringMesh: THREE.Mesh } {
  const group = new THREE.Group();
  const starMesh = new THREE.Mesh(starGeo, starMat);
  starMesh.castShadow = true;
  addInkOutline(starMesh, 1.1);

  const ringMesh = new THREE.Mesh(ringGeo, ringMat);
  ringMesh.rotation.x = Math.PI * 0.35;

  group.add(starMesh, ringMesh);
  return { group, starMesh, ringMesh };
}

export class JumpPlaySystem {
  readonly group = new THREE.Group();
  readonly mushroomSpots: { x: number; z: number }[] = [];
  private readonly mushrooms: BouncyMushroom[] = [];
  private readonly stars: FloatingStar[] = [];
  private readonly confetti: ConfettiBit[] = [];
  private starCount = 0;

  constructor(collisions: CollisionWorld) {
    // 1. Place 3 bouncy red-spotted mushrooms in open meadows clear of pads, paths, railway, and colliders
    const preferredMushrooms: [number, number][] = [
      [-10, 10],
      [14, -4],
      [-13, -6],
    ];
    const placed: { x: number; z: number }[] = [];

    const starGeo = new THREE.OctahedronGeometry(0.42, 0);
    const starMat = toonMat(0xffd23f, { emissive: 0xffb703, emissiveIntensity: 0.45 });
    const ringGeo = new THREE.TorusGeometry(0.62, 0.045, 6, 18);
    const ringMat = toonMat(0xfffaf0, { emissive: 0xffd23f, emissiveIntensity: 0.35 });

    for (let i = 0; i < preferredMushrooms.length; i++) {
      const [px, pz] = preferredMushrooms[i];
      const spot = findClearMeadowSpot(px, pz, placed, collisions, 2.4, 8.5, false);
      placed.push({ x: spot.x, z: spot.z });
      this.mushroomSpots.push({ x: spot.x, z: spot.z });

      const { group: mGroup, capGroup } = createMushroomMesh();
      mGroup.position.set(spot.x, spot.y, spot.z);
      this.group.add(mGroup);

      this.mushrooms.push({
        group: mGroup,
        capGroup,
        x: spot.x,
        z: spot.z,
        groundY: spot.y,
        topY: spot.y + 1.05,
        bounceAnim: 0,
        cooldown: 0,
      });

      // Bonus high floating golden star directly above each bouncy mushroom!
      const s = createStarMesh(starGeo, starMat, ringGeo, ringMat);
      const baseY = spot.y + 4.4;
      s.group.position.set(spot.x, baseY, spot.z);
      this.group.add(s.group);
      this.stars.push({
        ...s,
        x: spot.x,
        z: spot.z,
        groundY: spot.y,
        baseY,
        phase: i * 1.4,
        collected: false,
        respawnTimer: 0,
        appearScale: 1,
      });
    }

    // 2. Place 3 jump-height golden stars hovering along inviting plaza paths/meadows (clear of colliders & mushrooms)
    const lowStarCoords: [number, number][] = [
      [0, 12.5],   // south path toward Compass Island
      [-9.5, 2.0], // west path toward Market
      [8.5, -9.5], // northeast meadow toward Colors & Treehouse
    ];
    lowStarCoords.forEach(([sx, sz], idx) => {
      const spot = findClearMeadowSpot(sx, sz, placed, collisions, 2.2, 4.2, true);
      placed.push({ x: spot.x, z: spot.z });
      const baseY = spot.y + 2.35;
      const s = createStarMesh(starGeo, starMat, ringGeo, ringMat);
      s.group.position.set(spot.x, baseY, spot.z);
      this.group.add(s.group);
      this.stars.push({
        ...s,
        x: spot.x,
        z: spot.z,
        groundY: spot.y,
        baseY,
        phase: (idx + 3) * 1.2,
        collected: false,
        respawnTimer: 0,
        appearScale: 1,
      });
    });

    // 3. Pooled mini confetti pop particles for star bursts
    const bitGeo = new THREE.OctahedronGeometry(0.16, 0);
    for (let i = 0; i < 24; i++) {
      const mat = toonMat(CONFETTI_COLORS[i % CONFETTI_COLORS.length], {
        emissive: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        emissiveIntensity: 0.35,
      });
      const mesh = new THREE.Mesh(bitGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.confetti.push({
        mesh,
        active: false,
        age: 0,
        maxAge: 0.65,
        vx: 0,
        vy: 0,
        vz: 0,
        rotSpeed: 6,
      });
    }
  }

  private spawnBurst(x: number, y: number, z: number): void {
    let spawned = 0;
    for (const bit of this.confetti) {
      if (bit.active) continue;
      const angle = (spawned / 8) * Math.PI * 2 + Math.random() * 0.4;
      const speed = 2.6 + Math.random() * 2.2;
      bit.active = true;
      bit.age = 0;
      bit.maxAge = 0.55 + Math.random() * 0.2;
      bit.vx = Math.cos(angle) * speed;
      bit.vy = 2.8 + Math.random() * 2.4;
      bit.vz = Math.sin(angle) * speed;
      bit.rotSpeed = 5 + Math.random() * 6;
      bit.mesh.position.set(x, y, z);
      bit.mesh.scale.setScalar(1);
      bit.mesh.visible = true;
      spawned++;
      if (spawned >= 8) break;
    }
  }

  update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    playerVelY: number,
    isGrounded: boolean,
    checkTriggers: boolean,
    reducedMotion = false,
  ): JumpPlayEvent {
    let bounced = false;
    let starsCaught = 0;
    let milestone = false;

    // Update bouncy mushrooms
    for (const m of this.mushrooms) {
      if (m.cooldown > 0) m.cooldown -= dt;

      if (checkTriggers && m.cooldown <= 0) {
        const distXZ = Math.hypot(playerPos.x - m.x, playerPos.z - m.z);
        if (distXZ < 1.35 && playerPos.y <= m.topY + 0.5 && playerVelY <= 0.6) {
          m.bounceAnim = 1.0;
          m.cooldown = 0.35;
          bounced = true;
        }
      }

      if (reducedMotion) {
        m.bounceAnim = 0;
        m.capGroup.scale.set(1, 1, 1);
        m.capGroup.position.y = 0.58;
      } else if (m.bounceAnim > 0) {
        m.bounceAnim = Math.max(0, m.bounceAnim - dt * 2.2);
        const s = Math.sin(m.bounceAnim * Math.PI * 3.0) * m.bounceAnim * 0.38;
        m.capGroup.scale.set(1 - s * 0.65, 1 + s, 1 - s * 0.65);
        m.capGroup.position.y = 0.58 + s * 0.28;
      } else {
        m.capGroup.scale.set(1, 1, 1);
        m.capGroup.position.y = 0.58;
      }
    }

    // Update golden star orbs
    const playerMidY = playerPos.y + 0.9;
    for (const s of this.stars) {
      if (s.collected) {
        s.respawnTimer -= dt;
        if (s.respawnTimer <= 0) {
          s.collected = false;
          s.appearScale = reducedMotion ? 1 : 0.05;
          s.group.visible = true;
        }
        continue;
      }

      if (reducedMotion) {
        s.appearScale = 1;
      } else if (s.appearScale < 1) {
        s.appearScale = Math.min(1, s.appearScale + dt * 3.8);
      }
      const bob = reducedMotion ? 0 : Math.sin(elapsed * 2.6 + s.phase) * 0.16;
      const curY = s.baseY + bob;
      s.group.position.y = curY;
      s.group.scale.setScalar(s.appearScale);
      if (!reducedMotion) {
        s.starMesh.rotation.y = elapsed * 2.1 + s.phase;
        s.ringMesh.rotation.z = -elapsed * 1.5 + s.phase;
      }

      if (checkTriggers && (!isGrounded || playerPos.y > s.groundY + 0.9)) {
        const distXZ = Math.hypot(playerPos.x - s.x, playerPos.z - s.z);
        if (distXZ < 1.25 && Math.abs(playerMidY - curY) < 1.35) {
          s.collected = true;
          s.respawnTimer = STAR_RESPAWN_SECONDS;
          s.group.visible = false;
          if (!reducedMotion) {
            this.spawnBurst(s.x, curY, s.z);
          }
          this.starCount += 1;
          starsCaught += 1;
          if (this.starCount % 5 === 0) milestone = true;
        }
      }
    }

    // Update mini confetti bursts
    for (const bit of this.confetti) {
      if (!bit.active) continue;
      if (reducedMotion) {
        bit.active = false;
        bit.mesh.visible = false;
        continue;
      }
      bit.age += dt;
      if (bit.age >= bit.maxAge) {
        bit.active = false;
        bit.mesh.visible = false;
        continue;
      }
      const t = bit.age / bit.maxAge;
      bit.vy -= 11.0 * dt;
      bit.mesh.position.x += bit.vx * dt;
      bit.mesh.position.y += bit.vy * dt;
      bit.mesh.position.z += bit.vz * dt;
      bit.mesh.rotation.x += bit.rotSpeed * dt;
      bit.mesh.rotation.y += bit.rotSpeed * 0.7 * dt;
      bit.mesh.scale.setScalar(Math.max(0.01, 1 - t));
    }

    return {
      bounced,
      launchVelY: MUSHROOM_BOUNCE_VEL,
      starsCaught,
      totalStars: this.starCount,
      milestone,
    };
  }
}
