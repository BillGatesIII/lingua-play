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
  private currentLookAt = new THREE.Vector3(0, 3.2, 0);
  private desiredPos = new THREE.Vector3();
  private desiredLookAt = new THREE.Vector3();

  constructor(camera: THREE.PerspectiveCamera) {
    this.camera = camera;
  }

  rotateYaw(delta: number): void {
    this.yaw += delta;
  }

  zoom(delta: number): void {
    this.distance = Math.max(MIN_DISTANCE, Math.min(MAX_DISTANCE, this.distance + delta));
  }

  setFocusTarget(pos: THREE.Vector3, lookAt: THREE.Vector3): void {
    this.focusPos = pos.clone();
    this.focusLookAt = lookAt.clone();
  }

  clearFocusTarget(): void {
    this.focusPos = null;
    this.focusLookAt = null;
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
      this.desiredPos.copy(this.focusPos);
      this.desiredLookAt.copy(this.focusLookAt);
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
