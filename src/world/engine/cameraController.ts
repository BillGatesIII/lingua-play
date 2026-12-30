import * as THREE from 'three';

const DEFAULT_PITCH = 0.58;
const DEFAULT_DISTANCE = 21.0;
const MIN_DISTANCE = 11.5;
const MAX_DISTANCE = 30.0;

export class CameraController {
  readonly camera: THREE.PerspectiveCamera;
  yaw = 0;
  distance = DEFAULT_DISTANCE;
  pitch = DEFAULT_PITCH;

  private focusPos: THREE.Vector3 | null = null;
  private focusLookAt: THREE.Vector3 | null = null;
  private focusMinHalfWidth = 0;
  private currentLookAt = new THREE.Vector3(0, 3.2, 0);
  private desiredPos = new THREE.Vector3();
  private desiredLookAt = new THREE.Vector3();
  private readonly tmpOffset = new THREE.Vector3();

  constructor(camera: THREE.PerspectiveCamera) {
    this.camera = camera;
  }

  rotateYaw(delta: number): void {
    this.yaw += delta;
  }

  zoom(delta: number): void {
    this.distance = Math.max(MIN_DISTANCE, Math.min(MAX_DISTANCE, this.distance + delta));
  }

  setFocusTarget(pos: THREE.Vector3, lookAt: THREE.Vector3, minHalfWidth = 0): void {
    this.focusPos = pos.clone();
    this.focusLookAt = lookAt.clone();
    this.focusMinHalfWidth = minHalfWidth;
  }

  clearFocusTarget(): void {
    this.focusPos = null;
    this.focusLookAt = null;
    this.focusMinHalfWidth = 0;
  }

  isFocused(): boolean {
    return this.focusPos !== null;
  }

  snapToTarget(playerPos: THREE.Vector3): void {
    this.currentLookAt.set(playerPos.x, playerPos.y + 1.5, playerPos.z);
    const horiz = Math.cos(this.pitch) * this.distance;
    const vert = Math.sin(this.pitch) * this.distance;
    this.camera.position.set(
      playerPos.x + Math.sin(this.yaw) * horiz,
      playerPos.y + 1.5 + vert,
      playerPos.z + Math.cos(this.yaw) * horiz,
    );
    this.camera.lookAt(this.currentLookAt);
  }

  update(dt: number, playerPos: THREE.Vector3, reducedMotion = false): void {
    const smooth = reducedMotion ? 1 : 1 - Math.exp(-7.0 * dt);

    if (this.focusPos && this.focusLookAt) {
      this.desiredLookAt.copy(this.focusLookAt);
      if (this.focusMinHalfWidth > 0 && this.camera.aspect > 0) {
        this.tmpOffset.subVectors(this.focusPos, this.focusLookAt);
        const curDist = this.tmpOffset.length();
        const halfFovRad = THREE.MathUtils.degToRad(this.camera.fov * 0.5);
        const curHalfW = curDist * Math.tan(halfFovRad) * this.camera.aspect;
        const scale = curHalfW < this.focusMinHalfWidth
          ? Math.min(2.1, this.focusMinHalfWidth / Math.max(0.5, curHalfW))
          : 1;
        this.desiredPos.copy(this.focusLookAt).addScaledVector(this.tmpOffset, scale);
      } else {
        this.desiredPos.copy(this.focusPos);
      }
    } else {
      const horiz = Math.cos(this.pitch) * this.distance;
      const vert = Math.sin(this.pitch) * this.distance;
      this.desiredLookAt.set(playerPos.x, playerPos.y + 1.45, playerPos.z);
      this.desiredPos.set(
        playerPos.x + Math.sin(this.yaw) * horiz,
        playerPos.y + 1.45 + vert,
        playerPos.z + Math.cos(this.yaw) * horiz,
      );
    }

    this.camera.position.lerp(this.desiredPos, smooth);
    this.currentLookAt.lerp(this.desiredLookAt, smooth);
    this.camera.lookAt(this.currentLookAt);
  }
}
