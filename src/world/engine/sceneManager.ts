import * as THREE from 'three';
import { disposeObjectTree } from './toonMaterials';

/** Safely checks whether WebGL is available in this environment (false in jsdom or restricted browsers). */
export function isWebGLAvailable(): boolean {
  if (typeof document === 'undefined' || typeof window === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    if (typeof canvas.getContext !== 'function') return false;
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
    return Boolean(gl);
  } catch {
    return false;
  }
}

export class SceneManager {
  readonly container: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;

  private rafId: number | null = null;
  private lastTime = 0;
  private elapsed = 0;
  private paused = false;
  private disposed = false;
  private resizeObserver: ResizeObserver | null = null;
  private onUpdate: ((dt: number, elapsed: number) => void) | null = null;

  constructor(container: HTMLElement) {
    this.container = container;
    this.scene = new THREE.Scene();

    const width = Math.max(container.clientWidth || window.innerWidth || 1024, 1);
    const height = Math.max(container.clientHeight || window.innerHeight || 768, 1);

    this.camera = new THREE.PerspectiveCamera(46, width / height, 0.3, 320);
    this.camera.position.set(0, 14, 22);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;

    this.canvas = this.renderer.domElement;
    this.canvas.className = 'world-canvas';
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute('aria-label', 'Isla Lingua en 3D');
    container.append(this.canvas);

    this.resizeObserver = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => this.handleResize())
      : null;
    this.resizeObserver?.observe(container);
    window.addEventListener('resize', this.handleResize);
    document.addEventListener('visibilitychange', this.handleVisibility);
  }

  private handleResize = (): void => {
    if (this.disposed) return;
    const width = Math.max(this.container.clientWidth || window.innerWidth || 1024, 1);
    const height = Math.max(this.container.clientHeight || window.innerHeight || 768, 1);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  };

  private handleVisibility = (): void => {
    this.paused = document.hidden;
    if (!this.paused) {
      this.lastTime = performance.now();
    }
  };

  start(onUpdate: (dt: number, elapsed: number) => void): void {
    this.onUpdate = onUpdate;
    this.lastTime = performance.now();
    const tick = (now: number) => {
      if (this.disposed) return;
      this.rafId = window.requestAnimationFrame(tick);
      if (this.paused) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
      this.lastTime = now;
      this.elapsed += dt;
      this.onUpdate?.(dt, this.elapsed);
      this.renderer.render(this.scene, this.camera);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.resizeObserver?.disconnect();
    window.removeEventListener('resize', this.handleResize);
    document.removeEventListener('visibilitychange', this.handleVisibility);
    disposeObjectTree(this.scene);
    this.renderer.dispose();
    this.canvas.remove();
  }
}
