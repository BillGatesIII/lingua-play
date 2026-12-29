import * as THREE from 'three';
import type { WorldLights } from './moods';
import { addInkOutline, createBlobShadow, createSignSprite, toonMat } from './toonMaterials';

export const ISLAND_RADIUS = 74;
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
  | 'garden'
  | 'melody'
  | 'balance'
  | 'stars'
  | 'mosaic';

export interface LandmarkPad {
  id: LandmarkId;
  x: number;
  z: number;
  padRadius: number;
  height: number;
}

export const LANDMARK_PADS: Record<LandmarkId, LandmarkPad> = {
  plaza: { id: 'plaza', x: 0, z: 0, padRadius: 9, height: 2.2 },
  questBoard: { id: 'questBoard', x: 7, z: -5, padRadius: 4.5, height: 2.2 },
  treehouse: { id: 'treehouse', x: -3.5, z: -18, padRadius: 7.5, height: 2.6 },
  market: { id: 'market', x: -26, z: 4.5, padRadius: 8.5, height: 2.2 },
  recipe: { id: 'recipe', x: -28, z: -16.5, padRadius: 8.0, height: 2.8 },
  detective: { id: 'detective', x: -17.5, z: -31.5, padRadius: 8.0, height: 3.1 },
  station: { id: 'station', x: 2, z: -39.5, padRadius: 9.5, height: 3.4 },
  colors: { id: 'colors', x: 26, z: -18.5, padRadius: 8.5, height: 3.0 },
  words: { id: 'words', x: 32.5, z: 3.5, padRadius: 8.0, height: 3.4 },
  garden: { id: 'garden', x: 23, z: 21, padRadius: 8.5, height: 2.2 },
  compass: { id: 'compass', x: 0, z: 33, padRadius: 6.5, height: 1.4 },
  melody: { id: 'melody', x: -24, z: 32, padRadius: 8.0, height: 1.7 },
  balance: { id: 'balance', x: 25, z: -37, padRadius: 8.0, height: 3.5 },
  stars: { id: 'stars', x: -45, z: -6, padRadius: 8.0, height: 3.8 },
  mosaic: { id: 'mosaic', x: 43, z: 21, padRadius: 8.0, height: 2.5 },
};

export const PATH_SEGMENTS: readonly [readonly [number, number], readonly [number, number]][] = [
  [[0, 0], [-26, 4.5]],      // Plaza -> Market
  [[0, 0], [-3.5, -18]],     // Plaza -> Treehouse
  [[-3.5, -18], [-28, -16.5]], // Treehouse -> Recipe
  [[-26, 4.5], [-28, -16.5]],  // Market -> Recipe
  [[-3.5, -18], [-17.5, -31.5]], // Treehouse -> Detective
  [[-17.5, -31.5], [2, -39.5]],  // Detective -> Station
  [[-3.5, -18], [26, -18.5]],    // Treehouse -> Colors
  [[0, 0], [26, -18.5]],         // Plaza -> Colors
  [[0, 0], [32.5, 3.5]],         // Plaza -> Words
  [[0, 0], [23, 21]],            // Plaza -> Garden
  [[23, 21], [32.5, 3.5]],       // Garden -> Words
  [[0, 0], [0, 31]],             // Plaza -> Compass Dock
  [[23, 21], [0, 31]],           // Garden -> Compass Dock
  [[-26, 4.5], [0, 31]],         // Market -> Compass Dock
  // Scenic paths to the four expanded island destinations
  [[-26, 4.5], [-24, 32]],       // Market -> Melody Reef
  [[-24, 32], [0, 31]],          // Melody Reef -> Compass Dock
  [[-26, 4.5], [-45, -6]],       // Market -> Star Observatory
  [[-28, -16.5], [-45, -6]],     // Recipe -> Star Observatory
  [[2, -39.5], [25, -37]],       // Station -> Balance Workshop
  [[26, -18.5], [25, -37]],      // Colors -> Balance Workshop
  [[32.5, 3.5], [43, 21]],       // Words -> Mosaic Patio
  [[23, 21], [43, 21]],          // Garden -> Mosaic Patio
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
  // South lagoon cove carves inward for Compass Island dock & full 7x7 sailing grid
  const lagoonCarve = smoothstep(36, 43, z) * (1 - smoothstep(14, 24, Math.abs(x)));
  // Organic island edge wobble
  const angle = Math.atan2(z, x);
  const edgeOffset = Math.sin(angle * 3 + 0.5) * 2.2 + Math.cos(angle * 5 - 0.8) * 1.4;
  const coastRadius = ISLAND_RADIUS - 6.5 + edgeOffset;

  // Base meadow rolling hills
  let h = 2.0 + Math.sin(x * 0.085) * 0.42 + Math.cos(z * 0.09) * 0.42;
  // Slightly higher scenic north ridge behind the train station
  h += smoothstep(-10, -44, z) * 1.5;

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

const RAILWAY_CONTROL_XZ: readonly [number, number][] = [
  [LANDMARK_PADS.station.x, LANDMARK_PADS.station.z - 4.8],
  [22, -49],
  [40, -40],
  [48, -22],
  [52, -2],
  [55, 16],
  [50, 34],
  [32, 37],
  [16, 30],
  [10.5, 20.5],
  [0, 18.5],
  [-12, 19.5],
  [-24, 19.0],
  [-38, 17.5],
  [-51, 9],
  [-57, -6],
  [-54, -22],
  [-42, -36],
  [-28, -44],
  [-14, -47],
];

let cachedRailwayPoints: THREE.Vector3[] | null = null;

/** Smooth closed scenic railway loop hugging terrain height behind Estación Central. */
export function getRailwayPoints(): THREE.Vector3[] {
  if (cachedRailwayPoints) return cachedRailwayPoints;
  const xzCurve = new THREE.CatmullRomCurve3(
    RAILWAY_CONTROL_XZ.map(([x, z]) => new THREE.Vector3(x, 0, z)),
    true,
    'catmullrom',
    0.45,
  );
  const sampleCount = 72;
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < sampleCount; i++) {
    const p = xzCurve.getPointAt(i / sampleCount);
    const y = Math.max(1.25, getTerrainHeight(p.x, p.z)) + 0.18;
    pts.push(new THREE.Vector3(p.x, y, p.z));
  }
  cachedRailwayPoints = pts;
  return pts;
}

/** Fast minimum XZ distance to the sampled railway polyline. */
export function distToRailway(x: number, z: number): number {
  const pts = getRailwayPoints();
  let minD = 999;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const d = distToSegment(x, z, a.x, a.z, b.x, b.z);
    if (d < minD) minD = d;
  }
  return minD;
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
  return {
    palmTrunkMat: toonMat(0xb87d4b),
    trunkMat: toonMat(0x9a6539),
    palmLeafMat: toonMat(0x2f9e44),
    pineMats: [toonMat(0x17734b), toonMat(0x228b54), toonMat(0x2f9e44)],
    puffMatA: toonMat(0x2f9e44),
    puffMatB: toonMat(0x3eb357),
    puffSideMat: toonMat(0x47bd61),
    stemMat: toonMat(0x17734b),
    blossomMats: [
      toonMat(0xff6b6b),
      toonMat(0xffd23f),
      toonMat(0xff9ecb),
      toonMat(0x5b3df5),
      toonMat(0xffffff),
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

export function isNearAnyPadOrPath(x: number, z: number, extraMargin = 0): boolean {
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
  const size = 176;
  const segs = 128;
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
      if (z < -30 && y > 3.1 && Math.abs(x) > 12) {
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
  const waterGeo = new THREE.PlaneGeometry(380, 380, 36, 36);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = toonMat(0x169cc2, { transparent: true, opacity: 0.9, steps: 3 });
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.y = WATER_Y;
  waterMesh.receiveShadow = true;
  waterMesh.renderOrder = -2;
  group.add(waterMesh);

  // Contour-following shoreline foam texture matching exact island & south lagoon waterline
  const foamSize = 184;
  const texSize = 256;
  const foamCanvas = document.createElement('canvas');
  foamCanvas.width = texSize;
  foamCanvas.height = texSize;
  const foamCtx = foamCanvas.getContext('2d');
  if (foamCtx) {
    const img = foamCtx.createImageData(texSize, texSize);
    const data = img.data;
    for (let py = 0; py < texSize; py++) {
      const wz = ((py + 0.5) / texSize - 0.5) * foamSize;
      for (let px = 0; px < texSize; px++) {
        const wx = ((px + 0.5) / texSize - 0.5) * foamSize;
        const h = getTerrainHeight(wx, wz);
        const alpha = smoothstep(-1.35, -0.55, h) * (1 - smoothstep(0.02, 0.28, h));
        if (alpha > 0.004) {
          const i = (py * texSize + px) * 4;
          data[i] = 230;
          data[i + 1] = 251;
          data[i + 2] = 255;
          data[i + 3] = Math.round(alpha * 255);
        }
      }
    }
    foamCtx.putImageData(img, 0, 0);
  }
  const foamTex = new THREE.CanvasTexture(foamCanvas);
  foamTex.colorSpace = THREE.SRGBColorSpace;
  foamTex.minFilter = THREE.LinearFilter;
  foamTex.magFilter = THREE.LinearFilter;
  const foamGeo = new THREE.PlaneGeometry(foamSize, foamSize, 1, 1);
  foamGeo.rotateX(-Math.PI / 2);
  const foamMat = new THREE.MeshBasicMaterial({
    map: foamTex,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
  });
  const foamMesh = new THREE.Mesh(foamGeo, foamMat);
  foamMesh.position.y = WATER_Y + 0.12;
  group.add(foamMesh);

  // Central Plaza directional signpost
  const postGroup = new THREE.Group();
  postGroup.position.set(-5.2, LANDMARK_PADS.plaza.height, 4.8);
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
  collisions.addCircle(-5.2, 4.8, 0.55);

  // Cozy lanterns around the plaza and paths
  const lanternCoords: [number, number][] = [
    [-7.5, 1.5],
    [7.5, 1.5],
    [-2.8, -10.5],
    [13.5, -9.2],
    [-13.5, -8.2],
    [0, 14.2],
  ];
  for (const [lx, lz] of lanternCoords) {
    if (distToRailway(lx, lz) < 3.2) continue;
    group.add(makeLanternPost(lx, lz, lights));
    collisions.addCircle(lx, lz, 0.35);
  }

  // Deterministic trees placed safely outside landmark pads, paths, railway, and each other
  const sharedAssets = createTreeSharedAssets();
  let seed = 1337;
  const nextRand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const placedTrees: [number, number][] = [];
  for (let i = 0; i < 150; i++) {
    const angle = nextRand() * Math.PI * 2;
    const radius = 14 + nextRand() * 50;
    const tx = Math.cos(angle) * radius;
    const tz = Math.sin(angle) * radius;
    if (isNearAnyPadOrPath(tx, tz, 1.4)) continue;
    if (distToRailway(tx, tz) < 4.5) continue;
    const ty = getTerrainHeight(tx, tz);
    if (ty < 0.75) continue;
    // Keep southern lagoon sightline wide open
    if (tz > 26 && Math.abs(tx) < 18) continue;
    if (placedTrees.some(([px, pz]) => Math.hypot(tx - px, tz - pz) < 3.6)) continue;

    const kind = ty < 1.35 ? 'palm' : tz < -16 ? 'pine' : 'puff';
    const scale = 0.85 + nextRand() * 0.42;
    group.add(makeTree(tx, tz, scale, kind, sharedAssets));
    collisions.addCircle(tx, tz, 0.65 * scale);
    placedTrees.push([tx, tz]);
    if (placedTrees.length >= 80) break;
  }

  // Decorative stylized boulders around the coast & ridge (clear of railway, pads & paths)
  const rockCoords: [number, number, number][] = [
    [-46, 36, 1.9],
    [-60, 4, 2.2],
    [57, -26, 2.1],
    [57, 36, 1.8],
    [-36, -52, 2.5],
    [34, -52, 2.4],
    [22, 46, 1.6],
    [-32, 46, 1.6],
  ];
  for (const [rx, rz, rs] of rockCoords) {
    if (distToRailway(rx, rz) < 4.5 || isNearAnyPadOrPath(rx, rz, 1.4)) continue;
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
  for (let i = 0; i < 42; i++) {
    const angle = nextRand() * Math.PI * 2;
    const radius = 9 + nextRand() * 34;
    const fx = Math.cos(angle) * radius;
    const fz = Math.sin(angle) * radius;
    if (isNearAnyPadOrPath(fx, fz, 0.1)) continue;
    if (distToRailway(fx, fz) < 3.2) continue;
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
      foamMesh.scale.setScalar(1 + Math.sin(elapsed * 1.4) * 0.006);
      foamMat.opacity = 0.56 + Math.sin(elapsed * 1.5) * 0.12;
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
