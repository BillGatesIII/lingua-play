import * as THREE from 'three';

export const INK_HEX = '#1f1b3d';
export const INK_COLOR = 0x1f1b3d;

const gradientCache = new Map<number, THREE.DataTexture>();
const badgeTextureCache = new Map<string, THREE.CanvasTexture>();
const badgeTextureSet = new Set<THREE.Texture>();
let blobShadowTexture: THREE.CanvasTexture | null = null;

/** Cached 1D nearest-filtered toon gradient ramp for chunky cel-shaded look. */
export function getToonGradient(steps: 3 | 4 = 3): THREE.DataTexture {
  const existing = gradientCache.get(steps);
  if (existing) return existing;

  const data = steps === 3
    ? new Uint8Array([
        118, 118, 118, 255,
        196, 196, 196, 255,
        255, 255, 255, 255,
      ])
    : new Uint8Array([
        96, 96, 96, 255,
        156, 156, 156, 255,
        214, 214, 214, 255,
        255, 255, 255, 255,
      ]);

  const tex = new THREE.DataTexture(data, steps, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  gradientCache.set(steps, tex);
  return tex;
}

export interface ToonMatOptions {
  steps?: 3 | 4;
  emissive?: THREE.ColorRepresentation;
  emissiveIntensity?: number;
  transparent?: boolean;
  opacity?: number;
  side?: THREE.Side;
  map?: THREE.Texture;
  vertexColors?: boolean;
}

export function toonMat(color: THREE.ColorRepresentation, opts: ToonMatOptions = {}): THREE.MeshToonMaterial {
  return new THREE.MeshToonMaterial({
    color,
    gradientMap: getToonGradient(opts.steps ?? 3),
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 0,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
    side: opts.side ?? THREE.FrontSide,
    map: opts.map,
    vertexColors: opts.vertexColors ?? false,
  });
}

let sharedInkOutlineMat: THREE.MeshBasicMaterial | null = null;
function getInkOutlineMat(): THREE.MeshBasicMaterial {
  if (!sharedInkOutlineMat) {
    sharedInkOutlineMat = new THREE.MeshBasicMaterial({
      color: INK_COLOR,
      side: THREE.BackSide,
    });
  }
  return sharedInkOutlineMat;
}

/** Adds a chunky BackSide dark-ink outline mesh matching Lingua Play's sticker look. */
export function addInkOutline(mesh: THREE.Mesh, scale = 1.055): THREE.Mesh {
  const outline = new THREE.Mesh(mesh.geometry, getInkOutlineMat());
  outline.scale.setScalar(scale);
  outline.renderOrder = -1;
  outline.userData.isOutline = true;
  mesh.add(outline);
  return outline;
}

export interface BadgeTextureOptions {
  bg?: string;
  fg?: string;
  border?: string;
  width?: number;
  height?: number;
  fontSize?: number;
  radius?: number;
  shape?: 'pill' | 'circle' | 'rect';
}

/** Draws a crisp pill, rounded-rect, or circle badge onto an existing canvas. */
export function drawBadgeToCanvas(
  canvas: HTMLCanvasElement,
  text: string,
  opts: BadgeTextureOptions = {},
): void {
  const bg = opts.bg ?? '#ffffff';
  const fg = opts.fg ?? INK_HEX;
  const border = opts.border ?? INK_HEX;
  const width = opts.width ?? 256;
  const height = opts.height ?? 128;
  const shape = opts.shape ?? 'pill';
  const fontSize = opts.fontSize ?? Math.floor(height * 0.56);
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, width, height);
  const pad = Math.max(6, Math.round(Math.min(width, height) * 0.06));
  const lw = Math.max(6, Math.round(Math.min(width, height) * 0.05));
  ctx.fillStyle = bg;
  ctx.strokeStyle = border;
  ctx.lineWidth = lw;

  if (shape === 'circle') {
    const r = Math.min(width, height) / 2 - pad;
    ctx.beginPath();
    ctx.arc(width / 2, height / 2, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    const r = opts.radius ?? (shape === 'pill' ? height / 2 - pad : Math.min(width, height) * 0.16);
    const x = pad;
    const y = pad;
    const w = width - pad * 2;
    const h = height - pad * 2;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${fontSize}px 'Nunito', 'Segoe UI', 'Apple Color Emoji', 'Segoe UI Emoji', system-ui, sans-serif`;
  ctx.fillText(text, width / 2, height / 2 + fontSize * 0.04, width - pad * 3.5);
}

/** Offscreen CanvasTexture for signs, numbers, emojis, station banners, and letter tiles. */
export function createCanvasBadgeTexture(
  text: string,
  opts: BadgeTextureOptions = {},
): THREE.CanvasTexture {
  const bg = opts.bg ?? '#ffffff';
  const fg = opts.fg ?? INK_HEX;
  const border = opts.border ?? INK_HEX;
  const width = opts.width ?? 256;
  const height = opts.height ?? 128;
  const shape = opts.shape ?? 'pill';
  const fontSize = opts.fontSize ?? Math.floor(height * 0.56);
  const key = `${text}|${bg}|${fg}|${border}|${width}|${height}|${fontSize}|${shape}`;
  const cached = badgeTextureCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  drawBadgeToCanvas(canvas, text, { bg, fg, border, width, height, shape, fontSize, radius: opts.radius });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  badgeTextureCache.set(key, tex);
  badgeTextureSet.add(tex);
  return tex;
}

/** Creates a crisp floating label plane (Billboard-friendly) from text/emoji. */
export function createSignSprite(
  text: string,
  opts: BadgeTextureOptions & { worldWidth?: number; worldHeight?: number } = {},
): THREE.Sprite {
  const width = opts.width ?? 256;
  const height = opts.height ?? 96;
  const tex = createCanvasBadgeTexture(text, { ...opts, width, height });
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.renderOrder = 5;
  const w = opts.worldWidth ?? 3.6;
  const h = opts.worldHeight ?? (w * height) / width;
  sprite.scale.set(w, h, 1);
  return sprite;
}

function getBlobShadowTexture(): THREE.CanvasTexture {
  if (blobShadowTexture) return blobShadowTexture;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 6, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(31, 27, 61, 0.36)');
    grad.addColorStop(0.65, 'rgba(31, 27, 61, 0.16)');
    grad.addColorStop(1, 'rgba(31, 27, 61, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  blobShadowTexture = tex;
  return tex;
}

/** Soft dark blob shadow decal for crisp grounding at minimal GPU cost. */
export function createBlobShadow(radius = 0.85): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(radius * 2, radius * 2);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    map: getBlobShadowTexture(),
    transparent: true,
    depthWrite: false,
    opacity: 0.9,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.04;
  mesh.renderOrder = 0;
  return mesh;
}

/** Recursively disposes geometries & non-shared materials inside an object tree. */
export function disposeObjectTree(root: THREE.Object3D): void {
  const disposedGeos = new Set<THREE.BufferGeometry>();
  const disposedMats = new Set<THREE.Material>();

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Points || obj instanceof THREE.Line) {
      if (obj.geometry && !obj.geometry.userData?.shared && !disposedGeos.has(obj.geometry)) {
        obj.geometry.dispose();
        disposedGeos.add(obj.geometry);
      }
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (!m || m === sharedInkOutlineMat || m.userData?.shared || disposedMats.has(m)) continue;
        if ('map' in m && m.map && m.map !== blobShadowTexture && !badgeTextureSet.has(m.map as THREE.Texture)) {
          (m.map as THREE.Texture).dispose();
        }
        m.dispose();
        disposedMats.add(m);
      }
    } else if (obj instanceof THREE.Sprite) {
      if (obj.material && !obj.material.userData?.shared && !disposedMats.has(obj.material)) {
        if (obj.material.map && obj.material.map !== blobShadowTexture && !badgeTextureSet.has(obj.material.map)) {
          obj.material.map.dispose();
        }
        obj.material.dispose();
        disposedMats.add(obj.material);
      }
    }
  });
}
