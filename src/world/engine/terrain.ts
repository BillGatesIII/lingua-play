import * as THREE from 'three';
import type { WorldLights } from './moods';
import { addInkOutline, createBlobShadow, createSignSprite, toonMat } from './toonMaterials';

export const ISLAND_RADIUS = 52;
export const WATER_Y = 0;

export type LandmarkId =
  | 'plaza'
  | 'treehouse'
  | 'questBoard'
  | 'market'
  | 'compass'
  | 'colors'
  | 'recipe'
  | 'station'
  | 'detective'
  | 'words'
  | 'garden';

export interface LandmarkPad {
  id: LandmarkId;
  x: number;
  z: number;
  padRadius: number;
  height: number;
}

export const LANDMARK_PADS: Record<LandmarkId, LandmarkPad> = {
  plaza: { id: 'plaza', x: 0, z: 0, padRadius: 9, height: 2.2 },
  questBoard: { id: 'questBoard', x: 6, z: -4, padRadius: 4.5, height: 2.2 },
  treehouse: { id: 'treehouse', x: -3, z: -15, padRadius: 7.5, height: 2.6 },
  market: { id: 'market', x: -22, z: 4, padRadius: 8.5, height: 2.2 },
  recipe: { id: 'recipe', x: -24, z: -14, padRadius: 8.0, height: 2.8 },
  detective: { id: 'detective', x: -15, z: -27, padRadius: 8.0, height: 3.1 },
  station: { id: 'station', x: 2, z: -34, padRadius: 9.5, height: 3.4 },
  colors: { id: 'colors', x: 22, z: -16, padRadius: 8.5, height: 3.0 },
  words: { id: 'words', x: 28, z: 3, padRadius: 8.0, height: 3.4 },
  garden: { id: 'garden', x: 20, z: 18, padRadius: 8.5, height: 2.2 },
  compass: { id: 'compass', x: 0, z: 31, padRadius: 7.5, height: 1.4 },
};

export const PATH_SEGMENTS: readonly [readonly [number, number], readonly [number, number]][] = [
  [[0, 0], [-22, 4]],    // Plaza -> Market
  [[0, 0], [-3, -15]],   // Plaza -> Treehouse
  [[-3, -15], [-24, -14]], // Treehouse -> Recipe
  [[-22, 4], [-24, -14]],  // Market -> Recipe
  [[-3, -15], [-15, -27]], // Treehouse -> Detective
  [[-15, -27], [2, -34]],  // Detective -> Station
  [[-3, -15], [22, -16]],  // Treehouse -> Colors
  [[0, 0], [22, -16]],     // Plaza -> Colors
  [[0, 0], [28, 3]],       // Plaza -> Words
  [[0, 0], [20, 18]],      // Plaza -> Garden
  [[20, 18], [28, 3]],     // Garden -> Words
  [[0, 0], [0, 29]],       // Plaza -> Compass Dock
  [[20, 18], [0, 29]],     // Garden -> Compass Dock
  [[-22, 4], [0, 29]],     // Market -> Compass Dock
];

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function distToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  if (lenSq === 0) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq));
  return Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
}

function isOnPath(x: number, z: number): number {
  let minD = 999;
  for (const [[ax, az], [bx, bz]] of PATH_SEGMENTS) {
    const d = distToSegment(x, z, ax, az, bx, bz);
    if (d < minD) minD = d;
  }
  return minD;
}

/** Deterministic smooth heightmap where every landmark pad is flat for flush grounding. */
export function getTerrainHeight(x: number, z: number): number {
  const r = Math.hypot(x, z * 1.02);
  // South lagoon cove carves inward for Compass Island dock & sailing grid
  const lagoonCarve = smoothstep(32, 44, z) * (1 - smoothstep(14, 24, Math.abs(x)));
  // Organic island edge wobble
  const angle = Math.atan2(z, x);
  const edgeOffset = Math.sin(angle * 3 + 0.5) * 2.2 + Math.cos(angle * 5 - 0.8) * 1.4;
  const coastRadius = ISLAND_RADIUS - 6.5 + edgeOffset;

  // Base meadow rolling hills
  let h = 2.0 + Math.sin(x * 0.085) * 0.42 + Math.cos(z * 0.09) * 0.42;
  // Slightly higher scenic north ridge behind the train station
  h += smoothstep(-10, -40, z) * 1.5;

  // Shore drop-off into ocean
  const coastMask = 1 - smoothstep(coastRadius - 9, coastRadius + 5.5, r);
  const cliffFall = smoothstep(coastRadius + 5.5, coastRadius + 13, r);
  h = h * coastMask - cliffFall * 2.8 + (1 - coastMask) * 0.15;

  // Carve lagoon
  h = h * (1 - lagoonCarve) + (-1.5) * lagoonCarve;

  // Blend smoothly into flat landmark pads
  for (const pad of Object.values(LANDMARK_PADS)) {
    const d = Math.hypot(x - pad.x, z - pad.z);
    if (d < pad.padRadius + 5.5) {
      const w = 1 - smoothstep(pad.padRadius, pad.padRadius + 5.5, d);
      h = h * (1 - w) + pad.height * w;
    }
  }

  return h;
}

export interface CircleCollider {
  x: number;
  z: number;
  radius: number;
}

export class CollisionWorld {
  readonly colliders: CircleCollider[] = [];

  addCircle(x: number, z: number, radius: number): void {
    this.colliders.push({ x, z, radius });
  }

  isWalkable(x: number, z: number): boolean {
    if (Math.hypot(x, z) > ISLAND_RADIUS - 4) return false;
    return getTerrainHeight(x, z) >= 0.35;
  }

  /** Resolves player circle collision against static props and deep water shoreline. */
  resolveMovement(x: number, z: number, playerRadius = 0.72): { x: number; z: number } {
    let nx = x;
    let nz = z;

    // Slide against circular colliders (2 iterations for corners)
    for (let iter = 0; iter < 2; iter++) {
      for (const c of this.colliders) {
        const dx = nx - c.x;
        const dz = nz - c.z;
        const minDist = c.radius + playerRadius;
        const distSq = dx * dx + dz * dz;
        if (distSq < minDist * minDist) {
          const dist = Math.sqrt(distSq) || 0.001;
          nx = c.x + (dx / dist) * minDist;
          nz = c.z + (dz / dist) * minDist;
        }
      }
    }

    // Soft shoreline & outer island boundary
    const maxR = ISLAND_RADIUS - 5.2;
    const curR = Math.hypot(nx, nz);
    if (curR > maxR) {
      nx = (nx / curR) * maxR;
      nz = (nz / curR) * maxR;
    }

    if (getTerrainHeight(nx, nz) < 0.32) {
      // Gently push back toward plaza if stepping into deep water
      const toCenterLen = Math.hypot(nx, nz) || 1;
      let step = 0.35;
      while (step < 6 && getTerrainHeight(nx - (nx / toCenterLen) * step, nz - (nz / toCenterLen) * step) < 0.38) {
        step += 0.35;
      }
      nx -= (nx / toCenterLen) * step;
      nz -= (nz / toCenterLen) * step;
    }

    return { x: nx, z: nz };
  }
}

export interface TerrainBuildResult {
  group: THREE.Group;
  groundMesh: THREE.Mesh;
  waterMesh: THREE.Mesh;
  foamMesh: THREE.Mesh;
  update(elapsed: number, reducedMotion?: boolean): void;
}

interface TreeSharedAssets {
  palmTrunkMat: THREE.MeshToonMaterial;
  trunkMat: THREE.MeshToonMaterial;
  palmLeafMat: THREE.MeshToonMaterial;
  pineMats: readonly THREE.MeshToonMaterial[];
  puffMatA: THREE.MeshToonMaterial;
  puffMatB: THREE.MeshToonMaterial;
  puffSideMat: THREE.MeshToonMaterial;
  stemMat: THREE.MeshToonMaterial;
  blossomMats: readonly THREE.MeshToonMaterial[];
}

function createTreeSharedAssets(): TreeSharedAssets {
  const mark = <T extends THREE.Material>(m: T): T => { m.userData.shared = true; return m; };
  return {
    palmTrunkMat: mark(toonMat(0xb87d4b)),
    trunkMat: mark(toonMat(0x9a6539)),
    palmLeafMat: mark(toonMat(0x2f9e44)),
    pineMats: [mark(toonMat(0x17734b)), mark(toonMat(0x228b54)), mark(toonMat(0x2f9e44))],
    puffMatA: mark(toonMat(0x2f9e44)),
    puffMatB: mark(toonMat(0x3eb357)),
    puffSideMat: mark(toonMat(0x47bd61)),
    stemMat: mark(toonMat(0x17734b)),
    blossomMats: [
      mark(toonMat(0xff6b6b)),
      mark(toonMat(0xffd23f)),
      mark(toonMat(0xff9ecb)),
      mark(toonMat(0x5b3df5)),
      mark(toonMat(0xffffff)),
    ],
  };
}

function makeTree(x: number, z: number, scale: number, kind: 'puff' | 'pine' | 'palm', assets: TreeSharedAssets): THREE.Group {
  const g = new THREE.Group();
  const y = getTerrainHeight(x, z);
  g.position.set(x, y, z);

  g.add(createBlobShadow(1.6 * scale));

  if (kind === 'palm') {
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18 * scale, 0.3 * scale, 4.2 * scale, 7),
      assets.palmTrunkMat,
    );
    trunk.position.y = 2.1 * scale;
    trunk.rotation.z = Math.sin(x + z) * 0.14;
    trunk.castShadow = true;
    g.add(trunk);

    const crownY = 4.1 * scale;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const frond = new THREE.Mesh(new THREE.ConeGeometry(0.65 * scale, 2.5 * scale, 5), assets.palmLeafMat);
      frond.position.set(Math.cos(a) * 1.0 * scale, crownY, Math.sin(a) * 1.0 * scale);
      frond.rotation.z = -Math.PI * 0.42;
      frond.rotation.y = -a;
      frond.castShadow = true;
      g.add(frond);
    }
    return g;
  }

  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28 * scale, 0.4 * scale, 2.2 * scale, 7),
    assets.trunkMat,
  );
  trunk.position.y = 1.1 * scale;
  trunk.castShadow = true;
  g.add(trunk);

  if (kind === 'pine') {
    for (let i = 0; i < 3; i++) {
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry((1.8 - i * 0.36) * scale, 2.1 * scale, 7),
        assets.pineMats[i],
      );
      cone.position.y = (2.4 + i * 1.2) * scale;
      cone.castShadow = true;
      g.add(cone);
    }
  } else {
    const foliageMat = ((Math.round(x * 3 + z) % 2) === 0) ? assets.puffMatA : assets.puffMatB;
    const main = new THREE.Mesh(new THREE.IcosahedronGeometry(1.65 * scale, 1), foliageMat);
    main.position.y = 3.1 * scale;
    main.scale.set(1.05, 0.92, 1.0);
    main.castShadow = true;
    addInkOutline(main, 1.035);
    g.add(main);

    const side = new THREE.Mesh(new THREE.IcosahedronGeometry(1.1 * scale, 1), assets.puffSideMat);
    side.position.set(0.95 * scale, 2.65 * scale, 0.35 * scale);
    side.castShadow = true;
    g.add(side);
  }
  return g;
}

function makeLanternPost(x: number, z: number, lights: WorldLights): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, getTerrainHeight(x, z), z);

  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 3.2, 6), toonMat(0x3f3763));
  post.position.y = 1.6;
  post.castShadow = true;
  g.add(post);

  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.35, 6), toonMat(0x1f1b3d));
  cap.position.y = 3.5;
  g.add(cap);

  const bulbMat = toonMat(0xfff4cf);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 8), bulbMat);
  bulb.position.y = 3.15;
  g.add(bulb);
  lights.lanternBulbs.push(bulbMat);

  if (lights.lanternLights.length < 6) {
    const pt = new THREE.PointLight(0xffcf5a, 0, 15, 1.6);
    pt.position.set(0, 3.1, 0);
    g.add(pt);
    lights.lanternLights.push(pt);
  }
  return g;
}

function makeFlowerPatch(x: number, z: number, seed: number, assets: TreeSharedAssets): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, getTerrainHeight(x, z), z);
  for (let i = 0; i < 4; i++) {
    const a = seed + i * 1.7;
    const fx = Math.cos(a) * 0.65;
    const fz = Math.sin(a) * 0.65;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.32, 4), assets.stemMat);
    stem.position.set(fx, 0.16, fz);
    g.add(stem);
    const blossom = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.16, 0),
      assets.blossomMats[(seed + i) % assets.blossomMats.length],
    );
    blossom.position.set(fx, 0.35, fz);
    g.add(blossom);
  }
  return g;
}

function isNearAnyPadOrPath(x: number, z: number, extraMargin = 0): boolean {
  for (const pad of Object.values(LANDMARK_PADS)) {
    if (Math.hypot(x - pad.x, z - pad.z) < pad.padRadius + 2.0 + extraMargin) return true;
  }
  return isOnPath(x, z) < 2.8 + extraMargin;
}

export function buildIslandTerrain(
  collisions: CollisionWorld,
  lights: WorldLights,
): TerrainBuildResult {
  const group = new THREE.Group();

  // Sculpted island mesh
  const size = 124;
  const segs = 96;
  const geo = new THREE.PlaneGeometry(size, size, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const cGrassA = new THREE.Color(0x52c46c);
  const cGrassB = new THREE.Color(0x6fd479);
  const cPath = new THREE.Color(0xf6dfa8);
  const cPlaza = new THREE.Color(0xf9ebd0);
  const cSand = new THREE.Color(0xfde7b0);
  const cCliff = new THREE.Color(0x8d82a8);
  const cRock = new THREE.Color(0x6c6589);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = getTerrainHeight(x, z);
    pos.setY(i, y);

    const pathD = isOnPath(x, z);
    const plazaD = Math.hypot(x, z);
    if (y < -0.5) {
      tmp.copy(cRock);
    } else if (y < 0.7) {
      tmp.copy(cSand);
    } else if (y < 1.2) {
      tmp.lerpColors(cSand, cGrassA, smoothstep(0.7, 1.2, y));
    } else if (plazaD < 7.2) {
      tmp.copy(cPlaza);
    } else if (pathD < 2.25) {
      tmp.lerpColors(cPath, cGrassA, smoothstep(1.3, 2.25, pathD));
    } else {
      const patch = 0.5 + 0.5 * Math.sin(x * 0.22) * Math.cos(z * 0.22);
      tmp.lerpColors(cGrassA, cGrassB, patch);
      if (z < -26 && y > 3.1 && Math.abs(x) > 10) {
        tmp.lerp(cCliff, 0.35);
      }
    }
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const groundMesh = new THREE.Mesh(geo, toonMat(0xffffff, { vertexColors: true, steps: 4 }));
  groundMesh.receiveShadow = true;
  groundMesh.name = 'island-ground';
  group.add(groundMesh);

  // Plaza compass medallion decal
  const medallionGeo = new THREE.CylinderGeometry(4.2, 4.4, 0.12, 24);
  const medallion = new THREE.Mesh(medallionGeo, toonMat(0xffd23f));
  medallion.position.set(0, LANDMARK_PADS.plaza.height + 0.02, 0);
  medallion.receiveShadow = true;
  group.add(medallion);

  const innerRing = new THREE.Mesh(
    new THREE.CylinderGeometry(3.2, 3.2, 0.15, 24),
    toonMat(0xfffaf0),
  );
  innerRing.position.set(0, LANDMARK_PADS.plaza.height + 0.02, 0);
  innerRing.receiveShadow = true;
  group.add(innerRing);

  const centerStar = new THREE.Mesh(
    new THREE.CylinderGeometry(1.15, 1.15, 0.18, 6),
    toonMat(0x5b3df5),
  );
  centerStar.position.set(0, LANDMARK_PADS.plaza.height + 0.02, 0);
  group.add(centerStar);

  // Turquoise stylized ocean plane
  const waterGeo = new THREE.PlaneGeometry(280, 280, 32, 32);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = toonMat(0x169cc2, { transparent: true, opacity: 0.9, steps: 3 });
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.y = WATER_Y;
  waterMesh.receiveShadow = true;
  waterMesh.renderOrder = -2;
  group.add(waterMesh);

  // Shoreline foam ring
  const foamGeo = new THREE.RingGeometry(43.2, 46.8, 48);
  foamGeo.rotateX(-Math.PI / 2);
  const foamMat = new THREE.MeshBasicMaterial({
    color: 0xe6fbff,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
  });
  const foamMesh = new THREE.Mesh(foamGeo, foamMat);
  foamMesh.position.y = WATER_Y + 0.06;
  group.add(foamMesh);

  // Central Plaza directional signpost
  const postGroup = new THREE.Group();
  postGroup.position.set(-4.2, LANDMARK_PADS.plaza.height, 4.2);
  const signPole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 3.0, 6), toonMat(0x8d5b34));
  signPole.position.y = 1.5;
  signPole.castShadow = true;
  postGroup.add(signPole);
  const board = createSignSprite('Isla Lingua 🦜', {
    bg: '#ffd23f',
    fg: '#1f1b3d',
    border: '#1f1b3d',
    width: 300,
    height: 82,
    fontSize: 40,
    worldWidth: 3.4,
  });
  board.position.y = 3.25;
  postGroup.add(board);
  group.add(postGroup);
  collisions.addCircle(-4.2, 4.2, 0.45);

  // Cozy lanterns around the plaza and paths
  const lanternCoords: [number, number][] = [
    [-7.2, 1.5],
    [7.2, 1.5],
    [-2.5, -9.2],
    [12, -8],
    [-12, -7],
    [0, 17],
  ];
  for (const [lx, lz] of lanternCoords) {
    group.add(makeLanternPost(lx, lz, lights));
    collisions.addCircle(lx, lz, 0.35);
  }

  // Deterministic trees placed safely outside landmark pads and paths
  const sharedAssets = createTreeSharedAssets();
  let seed = 1337;
  const nextRand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 62; i++) {
    const angle = nextRand() * Math.PI * 2;
    const radius = 12 + nextRand() * 31;
    const tx = Math.cos(angle) * radius;
    const tz = Math.sin(angle) * radius;
    if (isNearAnyPadOrPath(tx, tz, 1.2)) continue;
    const ty = getTerrainHeight(tx, tz);
    if (ty < 0.75) continue;
    // Keep southern lagoon sightline wide open
    if (tz > 24 && Math.abs(tx) < 16) continue;
    // Keep northern railway strip clear
    if (tz < -30 && tz > -42 && Math.abs(tx) < 26) continue;

    const kind = ty < 1.35 ? 'palm' : tz < -14 ? 'pine' : 'puff';
    const scale = 0.85 + nextRand() * 0.42;
    group.add(makeTree(tx, tz, scale, kind, sharedAssets));
    collisions.addCircle(tx, tz, 0.65 * scale);
  }

  // Decorative stylized boulders around the coast & ridge
  const rockCoords: [number, number, number][] = [
    [-34, 18, 1.8],
    [-36, -6, 2.2],
    [35, -18, 2.1],
    [34, 22, 1.7],
    [-26, -34, 2.5],
    [22, -35, 2.4],
    [16, 32, 1.5],
    [-16, 32, 1.6],
  ];
  for (const [rx, rz, rs] of rockCoords) {
    const rock = new THREE.Mesh(
      new THREE.DodecahedronGeometry(rs, 0),
      toonMat(0x8d82a8),
    );
    rock.position.set(rx, getTerrainHeight(rx, rz) + rs * 0.35, rz);
    rock.scale.set(1.2, 0.75, 1.0);
    rock.rotation.set(rx * 0.3, rz * 0.4, 0);
    rock.castShadow = true;
    rock.receiveShadow = true;
    group.add(rock);
    collisions.addCircle(rx, rz, rs * 0.9);
  }

  // Flower tufts scattered across meadows
  for (let i = 0; i < 34; i++) {
    const angle = nextRand() * Math.PI * 2;
    const radius = 8 + nextRand() * 28;
    const fx = Math.cos(angle) * radius;
    const fz = Math.sin(angle) * radius;
    if (isNearAnyPadOrPath(fx, fz, 0.1)) continue;
    if (getTerrainHeight(fx, fz) < 1.3) continue;
    group.add(makeFlowerPatch(fx, fz, i, sharedAssets));
  }

  const waterBasePos = waterGeo.getAttribute('position') as THREE.BufferAttribute;
  const baseY = new Float32Array(waterBasePos.count);
  for (let i = 0; i < waterBasePos.count; i++) baseY[i] = waterBasePos.getY(i);

  return {
    group,
    groundMesh,
    waterMesh,
    foamMesh,
    update(elapsed: number, reducedMotion = false) {
      if (reducedMotion) return;
      foamMesh.scale.setScalar(1 + Math.sin(elapsed * 1.4) * 0.018);
      for (let i = 0; i < waterBasePos.count; i++) {
        const wx = waterBasePos.getX(i);
        const wz = waterBasePos.getZ(i);
        waterBasePos.setY(
          i,
          baseY[i] + Math.sin(elapsed * 1.5 + wx * 0.09) * 0.12 + Math.cos(elapsed * 1.1 + wz * 0.11) * 0.1,
        );
      }
      waterBasePos.needsUpdate = true;
    },
  };
}
