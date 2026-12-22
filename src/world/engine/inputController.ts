import * as THREE from 'three';

export interface Interactable {
  id: string;
  label: string;
  englishLabel?: string;
  object: THREE.Object3D;
  radius: number;
  getPosition(out?: THREE.Vector3): THREE.Vector3;
  onInteract(): void;
}

export interface InputCallbacks {
  onGroundClick(point: THREE.Vector3): void;
  onInteractableClick(item: Interactable): void;
  onHoverChange(label: string | null, clientX: number, clientY: number): void;
  onJump(): void;
  onInteractKey(): void;
  onToggleMap(): void;
  onEscape(): void;
  onOrbitDelta(deltaYaw: number): void;
  onZoomDelta(deltaDist: number): void;
  /** Return true if active station handled the pointer event. */
  onStationPointerClick(raycaster: THREE.Raycaster): boolean;
  onStationPointerMove(raycaster: THREE.Raycaster): string | null;
  onStationPointerDrag(raycaster: THREE.Raycaster, phase: 'start' | 'move' | 'end'): boolean;
  isStationActive(): boolean;
  isModalOpen(): boolean;
}

export class InputController {
  private readonly canvas: HTMLCanvasElement;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly groundMesh: THREE.Mesh;
  private readonly callbacks: InputCallbacks;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();
  private interactables: Interactable[] = [];

  private keys = new Set<string>();
  private rightDragging = false;
  private rightPointerId: number | null = null;
  private activePointerId: number | null = null;
  private stationDragging = false;
  private downX = 0;
  private downY = 0;
  private lastX = 0;
  private lastY = 0;
  private movedDist = 0;

  constructor(
    canvas: HTMLCanvasElement,
    camera: THREE.PerspectiveCamera,
    groundMesh: THREE.Mesh,
    callbacks: InputCallbacks,
  ) {
    this.canvas = canvas;
    this.camera = camera;
    this.groundMesh = groundMesh;
    this.callbacks = callbacks;
    this.bind();
  }

  setInteractables(items: Interactable[]): void {
    this.interactables = items;
  }

  /** Returns normalized keyboard movement vector in world XZ space relative to camera yaw. */
  getKeyboardMoveVector(cameraYaw: number): { x: number; z: number } {
    if (this.callbacks.isModalOpen()) return { x: 0, z: 0 };
    let forward = 0;
    let right = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) forward += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) forward -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) right += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) right -= 1;
    if (forward === 0 && right === 0) return { x: 0, z: 0 };

    const len = Math.hypot(forward, right);
    forward /= len;
    right /= len;

    const sin = Math.sin(cameraYaw);
    const cos = Math.cos(cameraYaw);
    return {
      x: -sin * forward + cos * right,
      z: -cos * forward - sin * right,
    };
  }

  getKeyboardOrbit(): number {
    if (this.callbacks.isModalOpen() || this.callbacks.isStationActive()) return 0;
    let delta = 0;
    if (this.keys.has('KeyQ')) delta += 1;
    if (this.keys.has('KeyE')) delta -= 1;
    return delta;
  }

  private updateRay(clientX: number, clientY: number): void {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
  }

  private findHitInteractable(): Interactable | null {
    const roots = this.interactables.map((it) => it.object);
    if (roots.length === 0) return null;
    const hits = this.raycaster.intersectObjects(roots, true);
    if (hits.length === 0) return null;
    const hitObj = hits[0].object;
    for (const item of this.interactables) {
      let cur: THREE.Object3D | null = hitObj;
      while (cur) {
        if (cur === item.object) return item;
        cur = cur.parent;
      }
    }
    return null;
  }

  private onPointerDown = (e: PointerEvent): void => {
    this.downX = e.clientX;
    this.downY = e.clientY;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.movedDist = 0;

    if (e.button === 2) {
      this.rightDragging = true;
      this.rightPointerId = e.pointerId;
      return;
    }

    this.activePointerId = e.pointerId;
    if (this.callbacks.isStationActive() && !this.callbacks.isModalOpen()) {
      this.updateRay(e.clientX, e.clientY);
      if (this.callbacks.onStationPointerDrag(this.raycaster, 'start')) {
        this.stationDragging = true;
        this.canvas.setPointerCapture?.(e.pointerId);
      }
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (this.rightDragging) {
      const dx = e.clientX - this.lastX;
      this.lastX = e.clientX;
      if (!this.callbacks.isStationActive()) {
        this.callbacks.onOrbitDelta(-dx * 0.0075);
      }
      return;
    }

    this.movedDist += Math.hypot(e.clientX - this.lastX, e.clientY - this.lastY) * 0.25;
    this.lastX = e.clientX;
    this.lastY = e.clientY;

    if (this.callbacks.isModalOpen()) {
      this.callbacks.onHoverChange(null, e.clientX, e.clientY);
      this.canvas.style.cursor = 'default';
      return;
    }

    this.updateRay(e.clientX, e.clientY);

    if (this.stationDragging) {
      this.callbacks.onStationPointerDrag(this.raycaster, 'move');
      this.canvas.style.cursor = 'grabbing';
      return;
    }

    if (this.callbacks.isStationActive()) {
      const tip = this.callbacks.onStationPointerMove(this.raycaster);
      this.callbacks.onHoverChange(tip, e.clientX, e.clientY);
      this.canvas.style.cursor = tip ? 'pointer' : 'default';
      return;
    }

    const hit = this.findHitInteractable();
    if (hit) {
      this.callbacks.onHoverChange(hit.label, e.clientX, e.clientY);
      this.canvas.style.cursor = 'pointer';
    } else {
      this.callbacks.onHoverChange(null, e.clientX, e.clientY);
      this.canvas.style.cursor = 'default';
    }
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (e.button === 2 || (this.rightDragging && e.pointerId === this.rightPointerId)) {
      this.rightDragging = false;
      this.rightPointerId = null;
      return;
    }
    if (this.activePointerId === null || e.pointerId !== this.activePointerId) {
      return;
    }
    this.activePointerId = null;
    if (this.stationDragging) {
      this.stationDragging = false;
      this.updateRay(e.clientX, e.clientY);
      this.callbacks.onStationPointerDrag(this.raycaster, 'end');
      this.canvas.releasePointerCapture?.(e.pointerId);
      return;
    }

    const dragDistance = Math.hypot(e.clientX - this.downX, e.clientY - this.downY);
    if (dragDistance > 10 || this.movedDist > 24 || this.callbacks.isModalOpen()) return;

    this.updateRay(e.clientX, e.clientY);

    if (this.callbacks.isStationActive()) {
      this.callbacks.onStationPointerClick(this.raycaster);
      return;
    }

    const hit = this.findHitInteractable();
    if (hit) {
      this.callbacks.onInteractableClick(hit);
      return;
    }

    const groundHits = this.raycaster.intersectObject(this.groundMesh, false);
    if (groundHits.length > 0) {
      this.callbacks.onGroundClick(groundHits[0].point);
    }
  };

  private onPointerLeave = (): void => {
    this.callbacks.onHoverChange(null, 0, 0);
  };

  private onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private onWheel = (e: WheelEvent): void => {
    if (this.callbacks.isModalOpen() || this.callbacks.isStationActive()) return;
    e.preventDefault();
    this.callbacks.onZoomDelta(Math.sign(e.deltaY) * 1.15);
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    const t = e.target as Element | null;
    if (t?.closest?.('button,a,input,textarea,select,[contenteditable]') && e.code !== 'Escape') return;

    if (e.code === 'Escape') {
      this.callbacks.onEscape();
      return;
    }
    if (e.code === 'KeyM' && !this.callbacks.isStationActive()) {
      this.callbacks.onToggleMap();
      return;
    }

    this.keys.add(e.code);

    if (this.callbacks.isModalOpen() || this.callbacks.isStationActive()) return;

    if (e.code === 'Space') {
      e.preventDefault();
      this.callbacks.onJump();
    } else if (e.code === 'Enter' || e.code === 'KeyF') {
      this.callbacks.onInteractKey();
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private onPointerCancel = (e: PointerEvent): void => {
    if (this.activePointerId !== null && e.pointerId === this.activePointerId) {
      this.activePointerId = null;
      if (this.stationDragging) {
        this.stationDragging = false;
        this.callbacks.onStationPointerDrag(this.raycaster, 'end');
      }
    }
    if (this.rightPointerId !== null && e.pointerId === this.rightPointerId) {
      this.rightDragging = false;
      this.rightPointerId = null;
    }
  };

  private onBlur = (): void => {
    this.keys.clear();
    this.rightDragging = false;
    this.rightPointerId = null;
    this.activePointerId = null;
    if (this.stationDragging) {
      this.stationDragging = false;
      this.callbacks.onStationPointerDrag(this.raycaster, 'end');
    }
  };

  private bind(): void {
    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerCancel);
    this.canvas.addEventListener('pointerleave', this.onPointerLeave);
    this.canvas.addEventListener('contextmenu', this.onContextMenu);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  dispose(): void {
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerCancel);
    this.canvas.removeEventListener('pointerleave', this.onPointerLeave);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
    this.canvas.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
  }
}
