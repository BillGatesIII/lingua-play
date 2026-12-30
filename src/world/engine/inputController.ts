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
  onStationPointerDrag(raycaster: THREE.Raycaster, phase: 'start' | 'move' | 'end' | 'cancel'): boolean;
  onStationPointerCursor?(raycaster: THREE.Raycaster): string | null;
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
  private modOrbitDragging = false;
  private modOrbitPointerId: number | null = null;
  private modOrbitDragged = false;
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

  private safeSetPointerCapture(pointerId: number): void {
    try {
      this.canvas.setPointerCapture?.(pointerId);
    } catch {
      // Ignore capture errors when pointer is no longer active
    }
  }

  private safeReleasePointerCapture(pointerId: number): void {
    try {
      if (!this.canvas.hasPointerCapture || this.canvas.hasPointerCapture(pointerId)) {
        this.canvas.releasePointerCapture?.(pointerId);
      }
    } catch {
      // Ignore capture release errors
    }
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (e.button === 2) {
      if (this.rightDragging) return;
      this.rightDragging = true;
      this.rightPointerId = e.pointerId;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      return;
    }

    if (
      e.button === 0 &&
      (e.ctrlKey || e.shiftKey) &&
      !this.callbacks.isStationActive() &&
      !this.callbacks.isModalOpen()
    ) {
      if (this.modOrbitDragging || this.activePointerId !== null) return;
      e.preventDefault();
      this.downX = e.clientX;
      this.downY = e.clientY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.movedDist = 0;
      this.modOrbitDragging = true;
      this.modOrbitPointerId = e.pointerId;
      this.modOrbitDragged = false;
      this.canvas.style.cursor = 'grabbing';
      this.callbacks.onHoverChange(null, e.clientX, e.clientY);
      this.safeSetPointerCapture(e.pointerId);
      return;
    }

    if (this.activePointerId !== null || this.modOrbitDragging || this.rightDragging) {
      return;
    }

    this.downX = e.clientX;
    this.downY = e.clientY;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.movedDist = 0;
    this.activePointerId = e.pointerId;

    if (this.callbacks.isStationActive() && !this.callbacks.isModalOpen()) {
      this.updateRay(e.clientX, e.clientY);
      if (this.callbacks.onStationPointerDrag(this.raycaster, 'start')) {
        this.stationDragging = true;
        this.safeSetPointerCapture(e.pointerId);
      }
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (this.rightDragging) {
      if (this.rightPointerId !== null && e.pointerId !== this.rightPointerId) return;
      const dx = e.clientX - this.lastX;
      this.lastX = e.clientX;
      if (!this.callbacks.isStationActive()) {
        this.callbacks.onOrbitDelta(-dx * 0.0075);
      }
      return;
    }

    if (this.callbacks.isModalOpen()) {
      if (this.modOrbitDragging) {
        const capId = this.modOrbitPointerId;
        this.modOrbitDragging = false;
        this.modOrbitPointerId = null;
        this.modOrbitDragged = false;
        if (capId !== null) this.safeReleasePointerCapture(capId);
      }
      this.callbacks.onHoverChange(null, e.clientX, e.clientY);
      this.canvas.style.cursor = 'default';
      return;
    }

    if (this.modOrbitDragging) {
      if (this.modOrbitPointerId !== null && e.pointerId !== this.modOrbitPointerId) return;
      const dx = e.clientX - this.lastX;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      if (Math.hypot(e.clientX - this.downX, e.clientY - this.downY) >= 6) {
        this.modOrbitDragged = true;
      }
      if (!this.callbacks.isStationActive()) {
        this.callbacks.onOrbitDelta(-dx * 0.0085);
      }
      this.callbacks.onHoverChange(null, e.clientX, e.clientY);
      this.canvas.style.cursor = 'grabbing';
      return;
    }

    if (this.activePointerId !== null && e.pointerId !== this.activePointerId) {
      return;
    }

    if (this.stationDragging) {
      this.updateRay(e.clientX, e.clientY);
      this.callbacks.onStationPointerDrag(this.raycaster, 'move');
      this.canvas.style.cursor = 'grabbing';
      return;
    }

    this.movedDist += Math.hypot(e.clientX - this.lastX, e.clientY - this.lastY) * 0.25;
    this.lastX = e.clientX;
    this.lastY = e.clientY;

    this.updateRay(e.clientX, e.clientY);

    if (this.callbacks.isStationActive()) {
      const tip = this.callbacks.onStationPointerMove(this.raycaster);
      this.callbacks.onHoverChange(tip, e.clientX, e.clientY);
      const customCursor = this.callbacks.onStationPointerCursor?.(this.raycaster) ?? null;
      this.canvas.style.cursor = customCursor ?? (tip ? 'pointer' : 'default');
      return;
    }

    if (e.ctrlKey || e.shiftKey) {
      this.callbacks.onHoverChange(null, e.clientX, e.clientY);
      this.canvas.style.cursor = 'grab';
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
    if (this.modOrbitDragging && e.pointerId === this.modOrbitPointerId) {
      const wasDragged =
        this.modOrbitDragged || Math.hypot(e.clientX - this.downX, e.clientY - this.downY) >= 6;
      this.modOrbitDragging = false;
      this.modOrbitPointerId = null;
      this.modOrbitDragged = false;
      this.safeReleasePointerCapture(e.pointerId);
      if (!wasDragged && !this.callbacks.isStationActive() && !this.callbacks.isModalOpen()) {
        const rect = this.canvas.getBoundingClientRect();
        const centerX = rect.left + rect.width * 0.5;
        const dir = e.clientX < centerX ? 1 : -1;
        this.callbacks.onOrbitDelta(dir * 0.55);
      }
      this.canvas.style.cursor =
        (e.ctrlKey || e.shiftKey) && !this.callbacks.isStationActive() && !this.callbacks.isModalOpen()
          ? 'grab'
          : 'default';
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
      this.safeReleasePointerCapture(e.pointerId);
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

    if (!e.ctrlKey && !e.metaKey) {
      this.keys.add(e.code);
    }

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
    if (
      (e.key === 'Control' || e.key === 'Shift') &&
      !this.modOrbitDragging &&
      !this.rightDragging &&
      !this.stationDragging &&
      this.canvas.style.cursor === 'grab'
    ) {
      this.canvas.style.cursor = 'default';
    }
  };

  resetStationDrag(): void {
    const capId = this.activePointerId;
    this.activePointerId = null;
    if (this.stationDragging) {
      this.stationDragging = false;
      this.callbacks.onStationPointerDrag(this.raycaster, 'cancel');
    }
    if (capId !== null) this.safeReleasePointerCapture(capId);
    this.canvas.style.cursor = 'default';
  }

  private onPointerCancel = (e: PointerEvent): void => {
    if (this.activePointerId !== null && e.pointerId === this.activePointerId) {
      this.activePointerId = null;
      if (this.stationDragging) {
        this.stationDragging = false;
        this.callbacks.onStationPointerDrag(this.raycaster, 'cancel');
      }
      this.safeReleasePointerCapture(e.pointerId);
      this.canvas.style.cursor = 'default';
    }
    if (this.rightPointerId !== null && e.pointerId === this.rightPointerId) {
      this.rightDragging = false;
      this.rightPointerId = null;
    }
    if (this.modOrbitPointerId !== null && e.pointerId === this.modOrbitPointerId) {
      this.modOrbitDragging = false;
      this.modOrbitPointerId = null;
      this.modOrbitDragged = false;
      this.canvas.style.cursor = 'default';
    }
  };

  private onBlur = (): void => {
    this.keys.clear();
    this.rightDragging = false;
    this.rightPointerId = null;
    this.modOrbitDragging = false;
    this.modOrbitPointerId = null;
    this.modOrbitDragged = false;
    this.activePointerId = null;
    this.canvas.style.cursor = 'default';
    if (this.stationDragging) {
      this.stationDragging = false;
      this.callbacks.onStationPointerDrag(this.raycaster, 'cancel');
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
