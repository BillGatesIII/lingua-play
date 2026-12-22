import * as THREE from 'three';
import { PARROT_SCHEMES } from '../../shared/profile';
import { addInkOutline, INK_COLOR, toonMat } from '../engine/toonMaterials';

export class ParrotBuddy {
  readonly group = new THREE.Group();
  private readonly bodyMat: THREE.MeshToonMaterial;
  private readonly bellyMat: THREE.MeshToonMaterial;
  private readonly wingMat: THREE.MeshToonMaterial;
  private readonly crestMat: THREE.MeshToonMaterial;
  private readonly leftWing = new THREE.Group();
  private readonly rightWing = new THREE.Group();

  private guideTarget: THREE.Vector3 | null = null;
  private guideTimer = 0;
  private readonly scratchDesired = new THREE.Vector3();
  private readonly scratchDir = new THREE.Vector3();

  constructor(schemeIndex = 0) {
    const scheme = PARROT_SCHEMES[schemeIndex] ?? PARROT_SCHEMES[0];
    this.bodyMat = toonMat(scheme.body);
    this.bellyMat = toonMat(scheme.belly);
    this.wingMat = toonMat(scheme.wing);
    this.crestMat = toonMat(scheme.crest);

    const body = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), this.bodyMat);
    body.scale.set(0.95, 1.18, 0.92);
    body.castShadow = true;
    addInkOutline(body, 1.06);
    this.group.add(body);

    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), this.bellyMat);
    belly.position.set(0, -0.06, 0.14);
    this.group.add(belly);

    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.24, 6), toonMat(0xffd23f));
    beak.rotation.x = Math.PI * 0.55;
    beak.position.set(0, 0.16, 0.34);
    this.group.add(beak);

    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), toonMat(INK_COLOR));
      eye.position.set(side * 0.14, 0.2, 0.25);
      this.group.add(eye);
    }

    const crest = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.28, 5), this.crestMat);
    crest.position.set(0, 0.44, 0.04);
    crest.rotation.x = -0.35;
    this.group.add(crest);

    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.44, 5), this.crestMat);
    tail.position.set(0, -0.34, -0.22);
    tail.rotation.x = -2.3;
    this.group.add(tail);

    for (const [wing, side] of [[this.leftWing, -1], [this.rightWing, 1]] as const) {
      wing.position.set(side * 0.26, 0.08, 0);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.09, 0.28), this.wingMat);
      blade.position.x = side * 0.22;
      blade.castShadow = true;
      wing.add(blade);
      this.group.add(wing);
    }
  }

  setScheme(schemeIndex: number): void {
    const scheme = PARROT_SCHEMES[schemeIndex] ?? PARROT_SCHEMES[0];
    this.bodyMat.color.set(scheme.body);
    this.bellyMat.color.set(scheme.belly);
    this.wingMat.color.set(scheme.wing);
    this.crestMat.color.set(scheme.crest);
  }

  guideToward(target: THREE.Vector3): void {
    this.guideTarget = target.clone();
    this.guideTimer = 3.2;
  }

  update(dt: number, elapsed: number, playerPos: THREE.Vector3, playerYaw: number, isMoving: boolean): void {
    const flap = Math.sin(elapsed * (isMoving ? 15 : 10)) * (isMoving ? 0.68 : 0.45);
    this.leftWing.rotation.z = flap;
    this.rightWing.rotation.z = -flap;

    const desired = this.scratchDesired;
    if (this.guideTarget && this.guideTimer > 0) {
      this.guideTimer -= dt;
      const dir = this.scratchDir.copy(this.guideTarget).sub(playerPos);
      dir.y = 0;
      if (dir.lengthSq() > 0.1) dir.normalize();
      desired.copy(playerPos).addScaledVector(dir, 5.2);
      desired.y = playerPos.y + 3.4 + Math.sin(elapsed * 5) * 0.35;
      if (this.guideTimer <= 0) this.guideTarget = null;
    } else if (isMoving) {
      desired.set(
        playerPos.x + Math.cos(playerYaw) * 1.8 + Math.sin(elapsed * 2.2) * 0.5,
        playerPos.y + 2.85 + Math.sin(elapsed * 3.8) * 0.28,
        playerPos.z - Math.sin(playerYaw) * 1.8 + Math.cos(elapsed * 2.2) * 0.5,
      );
    } else {
      desired.set(
        playerPos.x + Math.cos(playerYaw) * 1.15,
        playerPos.y + 2.55 + Math.sin(elapsed * 2.8) * 0.14,
        playerPos.z - Math.sin(playerYaw) * 1.15,
      );
    }

    const alpha = 1 - Math.exp(-5.0 * dt);
    this.group.position.lerp(desired, alpha);
    const lookX = this.guideTarget ? this.guideTarget.x : playerPos.x + Math.sin(playerYaw) * 3;
    const lookZ = this.guideTarget ? this.guideTarget.z : playerPos.z + Math.cos(playerYaw) * 3;
    this.group.lookAt(lookX, this.group.position.y, lookZ);
  }
}
