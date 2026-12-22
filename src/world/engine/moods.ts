import * as THREE from 'three';
import type { IslandMood } from '../../shared/profile';

export interface WorldLights {
  hemi: THREE.HemisphereLight;
  sun: THREE.DirectionalLight;
  fill: THREE.DirectionalLight;
  lanternLights: THREE.PointLight[];
  lanternBulbs: THREE.MeshToonMaterial[];
}

export interface FireflySystem {
  points: THREE.Points;
  basePositions: Float32Array;
  phases: Float32Array;
  update(elapsed: number, active: boolean): void;
}

export const MOOD_LABELS: Record<IslandMood, { icon: string; es: string; en: string }> = {
  morning: { icon: '☀️', es: 'Mañana', en: 'Morning' },
  afternoon: { icon: '🌅', es: 'Tarde', en: 'Golden hour' },
  evening: { icon: '✨', es: 'Noche', en: 'Firefly night' },
};

export function createWorldLights(scene: THREE.Scene): WorldLights {
  const hemi = new THREE.HemisphereLight(0xfffaf0, 0x3b8c5a, 0.95);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff3d1, 1.35);
  sun.position.set(34, 48, 28);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.near = 10;
  sun.shadow.camera.far = 140;
  const extent = 54;
  sun.shadow.camera.left = -extent;
  sun.shadow.camera.right = extent;
  sun.shadow.camera.top = extent;
  sun.shadow.camera.bottom = -extent;
  sun.shadow.bias = -0.0008;
  scene.add(sun);

  const fill = new THREE.DirectionalLight(0xbdeff7, 0.42);
  fill.position.set(-28, 24, -22);
  scene.add(fill);

  return {
    hemi,
    sun,
    fill,
    lanternLights: [],
    lanternBulbs: [],
  };
}

export function createFireflies(scene: THREE.Scene, count = 64): FireflySystem {
  const positions = new Float32Array(count * 3);
  const basePositions = new Float32Array(count * 3);
  const phases = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const angle = (i * 2.39996) % (Math.PI * 2);
    const radius = 5 + ((i * 7.31) % 36);
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius - 4;
    const y = 2.0 + ((i * 1.97) % 4.5);
    basePositions[i * 3] = x;
    basePositions[i * 3 + 1] = y;
    basePositions[i * 3 + 2] = z;
    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;
    phases[i] = i * 0.87;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx2d = canvas.getContext('2d');
  if (ctx2d) {
    const grad = ctx2d.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, 'rgba(255, 250, 180, 1)');
    grad.addColorStop(0.45, 'rgba(255, 224, 90, 0.78)');
    grad.addColorStop(1, 'rgba(255, 210, 63, 0)');
    ctx2d.fillStyle = grad;
    ctx2d.fillRect(0, 0, 64, 64);
  }
  const glowTex = new THREE.CanvasTexture(canvas);

  const mat = new THREE.PointsMaterial({
    map: glowTex,
    color: 0xffec73,
    size: 1.15,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
  });

  const points = new THREE.Points(geo, mat);
  points.visible = false;
  scene.add(points);

  return {
    points,
    basePositions,
    phases,
    update(elapsed: number, active: boolean) {
      points.visible = active;
      if (!active) return;
      const attr = geo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < count; i++) {
        const ph = phases[i];
        const bx = basePositions[i * 3];
        const by = basePositions[i * 3 + 1];
        const bz = basePositions[i * 3 + 2];
        attr.setXYZ(
          i,
          bx + Math.sin(elapsed * 0.9 + ph) * 1.4,
          by + Math.sin(elapsed * 1.6 + ph * 1.7) * 0.8,
          bz + Math.cos(elapsed * 0.7 + ph * 1.3) * 1.4,
        );
      }
      attr.needsUpdate = true;
      mat.opacity = 0.65 + 0.3 * Math.sin(elapsed * 2.2);
    },
  };
}

export function applyIslandMood(
  scene: THREE.Scene,
  lights: WorldLights,
  mood: IslandMood,
  fireflies: FireflySystem,
): void {
  if (mood === 'morning') {
    scene.background = new THREE.Color(0x8fd3ff);
    scene.fog = new THREE.FogExp2(0xade5ff, 0.0062);
    lights.hemi.color.setHex(0xfffaf0);
    lights.hemi.groundColor.setHex(0x479e64);
    lights.hemi.intensity = 1.0;
    lights.sun.color.setHex(0xfff5d6);
    lights.sun.intensity = 1.32;
    lights.sun.position.set(34, 48, 28);
    lights.fill.color.setHex(0xbdeff7);
    lights.fill.intensity = 0.45;
    for (const pl of lights.lanternLights) { pl.intensity = 0; pl.visible = false; }
    for (const bulb of lights.lanternBulbs) {
      bulb.emissive.setHex(0x000000);
      bulb.emissiveIntensity = 0;
      bulb.color.setHex(0xfff4cf);
    }
    fireflies.points.visible = false;
  } else if (mood === 'afternoon') {
    scene.background = new THREE.Color(0xffc994);
    scene.fog = new THREE.FogExp2(0xffd6ad, 0.0068);
    lights.hemi.color.setHex(0xffe7c2);
    lights.hemi.groundColor.setHex(0x6e6a4f);
    lights.hemi.intensity = 0.88;
    lights.sun.color.setHex(0xffb566);
    lights.sun.intensity = 1.42;
    lights.sun.position.set(-46, 28, 30);
    lights.fill.color.setHex(0xff9ecb);
    lights.fill.intensity = 0.38;
    for (const pl of lights.lanternLights) { pl.intensity = 0.8; pl.visible = true; }
    for (const bulb of lights.lanternBulbs) {
      bulb.emissive.setHex(0xffc44d);
      bulb.emissiveIntensity = 0.7;
      bulb.color.setHex(0xffe49e);
    }
    fireflies.points.visible = false;
  } else {
    scene.background = new THREE.Color(0x282358);
    scene.fog = new THREE.FogExp2(0x322b6e, 0.0085);
    lights.hemi.color.setHex(0x8899ff);
    lights.hemi.groundColor.setHex(0x1f2b3d);
    lights.hemi.intensity = 0.65;
    lights.sun.color.setHex(0xcbd5ff);
    lights.sun.intensity = 0.85;
    lights.sun.position.set(-22, 42, -32);
    lights.fill.color.setHex(0xffb36b);
    lights.fill.intensity = 0.25;
    for (const pl of lights.lanternLights) { pl.intensity = 2.6; pl.visible = true; }
    for (const bulb of lights.lanternBulbs) {
      bulb.emissive.setHex(0xffd23f);
      bulb.emissiveIntensity = 1.4;
      bulb.color.setHex(0xfff1a8);
    }
    fireflies.points.visible = true;
  }
}
