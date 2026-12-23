import * as THREE from 'three';
import {
  CHAMELEONS,
  COLORS,
  generateRound,
  MAX_POTS,
  mix,
  mixFeedback,
  playfulClue,
  POTS,
  ROUND_LENGTH,
  togglePot,
  type ColorId,
  type PotId,
} from '../../games/colors/logic';
import { diagnoseColorMistake } from '../../shared/coach';
import { mulberry32, pick } from '../../shared/rng';
import { playSfx } from '../../shared/sfx';
import { speakEnglish } from '../../shared/voice';
import { Button } from '../../ui/components';
import { h } from '../../ui/dom';
import { LANDMARK_PADS, type CollisionWorld } from '../engine/terrain';
import { addInkOutline, createBlobShadow, createSignSprite, INK_COLOR, toonMat } from '../engine/toonMaterials';
import {
  awardStationReward,
  finishStationRound,
  makeStationSeed,
  pickUserData,
  renderStationHud,
  type StationContext,
  type WorldGameStation,
} from './stationBase';

const NEUTRAL_COLOR = 0xe2e8f0;
const NEUTRAL_LIQUID = 0xedf2f7;
const BRANCH_COLOR = 0x7b4f2b;
const BRANCH_DARK = 0x5c391d;
const LEAF_COLOR = 0x4fb35a;
const LEAF_DARK = 0x3b8f46;
const TONGUE_COLOR = 0xff6b9d;
const OUTLINE_MAT = new THREE.MeshBasicMaterial({ color: INK_COLOR, side: THREE.BackSide });
OUTLINE_MAT.userData.shared = true;

/** Adds a uniform-thickness dark-ink BackSide outline by pushing vertices along normals. */
function addNormalOutline(mesh: THREE.Mesh, thickness = 0.035): THREE.Mesh {
  const geo = mesh.geometry.clone();
  geo.computeVertexNormals();
  const pos = geo.getAttribute('position');
  const norm = geo.getAttribute('normal');
  for (let i = 0; i < pos.count; i++) {
    pos.setXYZ(
      i,
      pos.getX(i) + norm.getX(i) * thickness,
      pos.getY(i) + norm.getY(i) * thickness,
      pos.getZ(i) + norm.getZ(i) * thickness,
    );
  }
  pos.needsUpdate = true;
  const outline = new THREE.Mesh(geo, OUTLINE_MAT);
  outline.renderOrder = -1;
  outline.userData.isOutline = true;
  mesh.add(outline);
  return outline;
}

/** Builds a TubeGeometry whose ring radius smoothly tapers from `rStart` to `rEnd`. */
function createTaperedTube(
  curve: THREE.Curve<THREE.Vector3>,
  tubularSegments: number,
  radialSegments: number,
  rStart: number,
  rEnd: number,
): THREE.TubeGeometry {
  const geo = new THREE.TubeGeometry(curve, tubularSegments, 1, radialSegments, false);
  const pos = geo.getAttribute('position');
  const stride = radialSegments + 1;
  const center = new THREE.Vector3();
  const v = new THREE.Vector3();

  for (let i = 0; i <= tubularSegments; i++) {
    const u = i / tubularSegments;
    curve.getPointAt(u, center);
    const radius = rStart + (rEnd - rStart) * u;
    for (let j = 0; j < stride; j++) {
      const idx = i * stride + j;
      v.fromBufferAttribute(pos, idx).sub(center).multiplyScalar(radius).add(center);
      pos.setXYZ(idx, v.x, v.y, v.z);
    }
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function buildToonLeaf(length: number, width: number, color: number): THREE.Group {
  const leafGroup = new THREE.Group();
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.quadraticCurveTo(width * 0.72, length * 0.35, 0, length);
  shape.quadraticCurveTo(-width * 0.72, length * 0.35, 0, 0);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.045,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.018,
    bevelSegments: 2,
    curveSegments: 10,
  });
  geo.center();
  geo.translate(0, length * 0.48, 0);
  const mesh = new THREE.Mesh(geo, toonMat(color));
  mesh.castShadow = true;
  addNormalOutline(mesh, 0.024);
  leafGroup.add(mesh);
  return leafGroup;
}

function buildBranchGroup(): THREE.Group {
  const group = new THREE.Group();
  const barkMat = toonMat(BRANCH_COLOR);
  const darkBarkMat = toonMat(BRANCH_DARK);

  // Main rustic curving branch arching over the stone pedestal
  const mainCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-2.65, 1.02, -1.55),
    new THREE.Vector3(-1.45, 1.38, -1.62),
    new THREE.Vector3(0.0, 1.52, -1.6),
    new THREE.Vector3(1.5, 1.39, -1.56),
    new THREE.Vector3(2.65, 1.12, -1.62),
  ]);
  const mainBranch = new THREE.Mesh(createTaperedTube(mainCurve, 26, 10, 0.25, 0.19), barkMat);
  mainBranch.castShadow = true;
  mainBranch.receiveShadow = true;
  addNormalOutline(mainBranch, 0.032);
  group.add(mainBranch);

  // Rounded branch end caps so ends look chunky and solid
  const capL = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), darkBarkMat);
  capL.position.set(-2.65, 1.02, -1.55);
  capL.scale.set(0.75, 1, 1);
  addInkOutline(capL, 1.08);
  const capR = new THREE.Mesh(new THREE.SphereGeometry(0.19, 10, 8), darkBarkMat);
  capR.position.set(2.65, 1.12, -1.62);
  capR.scale.set(0.75, 1, 1);
  addInkOutline(capR, 1.08);
  group.add(capL, capR);

  // Two stubby root/fork supports planting the branch solidly into the rock (y = 0.9)
  const supportL = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 0.42, 8), darkBarkMat);
  supportL.position.set(-1.85, 1.06, -1.6);
  supportL.rotation.z = -0.2;
  supportL.castShadow = true;
  addInkOutline(supportL, 1.07);
  const supportR = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.21, 0.46, 8), darkBarkMat);
  supportR.position.set(1.82, 1.08, -1.58);
  supportR.rotation.z = 0.18;
  supportR.castShadow = true;
  addInkOutline(supportR, 1.07);
  group.add(supportL, supportR);

  // Cute sprouting right twig with two bright green toon leaves
  const twigCurveR = new THREE.CatmullRomCurve3([
    new THREE.Vector3(1.82, 1.32, -1.58),
    new THREE.Vector3(2.35, 1.66, -1.66),
    new THREE.Vector3(2.85, 2.02, -1.78),
  ]);
  const twigR = new THREE.Mesh(createTaperedTube(twigCurveR, 12, 8, 0.095, 0.055), barkMat);
  twigR.castShadow = true;
  addNormalOutline(twigR, 0.02);
  group.add(twigR);

  const leaf1 = buildToonLeaf(0.72, 0.44, LEAF_COLOR);
  leaf1.position.set(2.8, 2.0, -1.78);
  leaf1.rotation.set(0.25, -0.35, -0.78);
  const leaf2 = buildToonLeaf(0.58, 0.36, LEAF_DARK);
  leaf2.position.set(2.42, 1.72, -1.68);
  leaf2.rotation.set(-0.35, 0.3, -1.35);
  group.add(leaf1, leaf2);

  // Small left accent twig for balance
  const twigCurveL = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-1.95, 1.24, -1.6),
    new THREE.Vector3(-2.42, 1.62, -1.72),
    new THREE.Vector3(-2.78, 1.88, -1.85),
  ]);
  const twigL = new THREE.Mesh(createTaperedTube(twigCurveL, 10, 8, 0.085, 0.048), barkMat);
  twigL.castShadow = true;
  addNormalOutline(twigL, 0.02);
  const leaf3 = buildToonLeaf(0.56, 0.34, LEAF_COLOR);
  leaf3.position.set(-2.75, 1.86, -1.85);
  leaf3.rotation.set(0.2, 0.25, 0.92);
  group.add(twigL, leaf3);

  return group;
}

export class ColorsStation3D implements WorldGameStation {
  readonly id = 'colors' as const;
  readonly title = 'Atelier Camaleón';
  readonly emoji = '🎨';
  readonly position: THREE.Vector3;
  readonly interactRadius = 7.5;
  readonly cameraPos: THREE.Vector3;
  readonly cameraLookAt: THREE.Vector3;
  readonly group = new THREE.Group();

  private readonly rng = mulberry32(makeStationSeed(0x1319));
  private ctx: StationContext | null = null;
  private active = false;
  private targets: ColorId[] = [];
  private index = 0;
  private bowl: PotId[] = [];
  private chameleonName: (typeof CHAMELEONS)[number] = CHAMELEONS[0];
  private done = false;
  private earned: string[] = [];
  private message: string | null = null;
  private mistakes = 0;

  private readonly chameleonMat = toonMat(NEUTRAL_COLOR);
  private readonly liquidMat = toonMat(NEUTRAL_LIQUID);
  private readonly brushTipMat = toonMat(NEUTRAL_COLOR);
  private readonly banner: THREE.Sprite;
  private readonly chameleonGroup = new THREE.Group();
  private readonly headGroup = new THREE.Group();
  private readonly eyePivots: THREE.Group[] = [];
  private readonly tongueGroup = new THREE.Group();
  private readonly brushGroup = new THREE.Group();
  private readonly potGroups = new Map<PotId, THREE.Group>();
  private readonly cursorCache = new Map<string, string>();

  private readonly chameleonBaseY = 1.52;
  private readonly brushBasePos = new THREE.Vector3(1.65, 1.48, 1.15);

  private happyTimer = 0;
  private resetColorAfterHappy = false;
  private nudgeTimer = 0;
  private paintAnimTimer = 0;
  private hoveringChameleon = false;
  private hoverScale = 1;
  private animTime = 0;

  constructor(collisions: CollisionWorld) {
    const pad = LANDMARK_PADS.colors;
    this.position = new THREE.Vector3(pad.x, pad.height, pad.z);
    this.group.position.copy(this.position);
    this.cameraPos = new THREE.Vector3(pad.x, pad.height + 4.9, pad.z + 11.4);
    this.cameraLookAt = new THREE.Vector3(pad.x, pad.height + 1.95, pad.z - 0.15);

    // Painter's stone pedestal
    const rock = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.8, 0.9, 10), toonMat(0x9a91b5));
    rock.position.set(0, 0.45, -1.6);
    rock.receiveShadow = true;
    rock.castShadow = true;
    this.group.add(rock);

    this.banner = createSignSprite('🎨 Atelier Camaleón', {
      bg: '#bdf5d2',
      fg: '#17734b',
      border: '#1f1b3d',
      width: 340,
      height: 80,
      fontSize: 34,
      worldWidth: 4.5,
    });
    this.banner.position.set(0, 5.25, -1.45);
    this.group.add(this.banner);

    // Chunky wooden tree branch with leaves across the stone pedestal
    this.group.add(buildBranchGroup());

    // Build adorable, unmistakably chameleon 3D model gripping the branch
    this.buildChameleon();
    this.chameleonGroup.position.set(0, this.chameleonBaseY, -1.6);
    this.chameleonGroup.userData.isChameleon = true;
    this.group.add(this.chameleonGroup);

    // Mixing cauldron in front of the chameleon
    const cauldron = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 0.82, 0.9, 14), toonMat(0x2c2748));
    cauldron.position.set(0, 0.45, 1.15);
    cauldron.castShadow = true;
    addInkOutline(cauldron, 1.045);
    const liquid = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.0, 0.12, 14), this.liquidMat);
    liquid.position.set(0, 0.88, 1.15);
    this.group.add(cauldron, liquid);

    // Floating chunky 3D paintbrush beside the cauldron (shown when holding paint)
    this.buildPaintbrush();
    this.brushGroup.position.copy(this.brushBasePos);
    this.brushGroup.visible = false;
    this.group.add(this.brushGroup);

    // 5 Interactive 3D Paint Pots arranged in a front arc
    POTS.forEach((potId, idx) => {
      const angle = ((idx - 2) / 2.2) * 0.95;
      const g = new THREE.Group();
      g.position.set(Math.sin(angle) * 3.85, 0, Math.cos(angle) * 2.8 + 0.65);
      g.add(createBlobShadow(0.75));
      const bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.45, 0.78, 12), toonMat(COLORS[potId].hex));
      bucket.position.y = 0.4;
      bucket.castShadow = true;
      addInkOutline(bucket, 1.06);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.54, 0.06, 6, 14), toonMat(0xffffff));
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 0.78;
      const lbl = createSignSprite(COLORS[potId].name.es, {
        bg: '#ffffff',
        fg: '#1f1b3d',
        width: 170,
        height: 60,
        fontSize: 30,
        worldWidth: 1.5,
      });
      lbl.position.y = 1.32;
      g.add(bucket, rim, lbl);
      g.userData.potId = potId;
      this.potGroups.set(potId, g);
      this.group.add(g);
    });

    collisions.addCircle(pad.x, pad.z - 1.6, 3.0);
  }

  private buildChameleon(): void {
    // Arched, laterally-compressed chameleon torso (tall & narrow, not a round mouse body!)
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.84, 18, 14), this.chameleonMat);
    body.scale.set(1.36, 1.02, 0.56);
    body.position.set(-0.02, 1.04, 0);
    body.rotation.z = 0.09;
    body.castShadow = true;
    addInkOutline(body, 1.055);
    this.chameleonGroup.add(body);

    // Row of 7 cute dorsal crest spines running along the arched spine ridge
    const crestCount = 7;
    for (let i = 0; i < crestCount; i++) {
      const t = i / (crestCount - 1); // 0 = tail base, 1 = neck
      const angle = THREE.MathUtils.lerp(Math.PI * 0.84, Math.PI * 0.24, t);
      const rx = 1.14 * Math.cos(angle) - 0.04;
      const ry = 0.86 * Math.sin(angle) + 1.05 + 0.09 * Math.cos(angle);
      const height = 0.16 + Math.sin(t * Math.PI) * 0.11;
      const spine = new THREE.Mesh(new THREE.ConeGeometry(0.115, height, 7), this.chameleonMat);
      spine.position.set(rx, ry + height * 0.22, 0);
      spine.rotation.z = angle - Math.PI * 0.5;
      spine.scale.set(1.1, 1, 0.65);
      spine.castShadow = true;
      addInkOutline(spine, 1.09);
      this.chameleonGroup.add(spine);
    }

    // Neck collar bridge smoothing torso into head
    const neck = new THREE.Mesh(new THREE.SphereGeometry(0.46, 12, 10), this.chameleonMat);
    neck.scale.set(1.12, 1.02, 0.72);
    neck.position.set(0.88, 1.24, 0);
    neck.castShadow = true;
    addInkOutline(neck, 1.06);
    this.chameleonGroup.add(neck);

    // Iconic Chameleon Head with Helmet Casque & Protruding Turret Eyes
    this.headGroup.position.set(1.12, 1.34, 0);
    this.chameleonGroup.add(this.headGroup);

    const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 12), this.chameleonMat);
    cranium.scale.set(1.12, 0.96, 0.8);
    cranium.position.set(0.18, 0.02, 0);
    cranium.castShadow = true;
    addInkOutline(cranium, 1.055);
    this.headGroup.add(cranium);

    // Rounded, slightly boxy lizard snout (NOT a pointy mouse cone!)
    const snout = new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 12), this.chameleonMat);
    snout.scale.set(1.24, 0.76, 0.74);
    snout.position.set(0.56, -0.05, 0);
    snout.castShadow = true;
    addInkOutline(snout, 1.06);
    this.headGroup.add(snout);

    // Friendly lower jaw / chin puff
    const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.36, 12, 10), this.chameleonMat);
    jaw.scale.set(1.16, 0.44, 0.68);
    jaw.position.set(0.48, -0.25, 0);
    jaw.castShadow = true;
    addInkOutline(jaw, 1.065);
    this.headGroup.add(jaw);

    // Distinctive curved casque crest (helmet!) sweeping upward & backward
    const casqueShape = new THREE.Shape();
    casqueShape.moveTo(0.45, 0.25);
    casqueShape.quadraticCurveTo(0.12, 0.78, -0.34, 1.08);
    casqueShape.quadraticCurveTo(-0.46, 1.12, -0.42, 0.92);
    casqueShape.quadraticCurveTo(-0.22, 0.56, -0.32, 0.16);
    casqueShape.lineTo(0.45, 0.25);
    const casqueGeo = new THREE.ExtrudeGeometry(casqueShape, {
      depth: 0.22,
      bevelEnabled: true,
      bevelThickness: 0.11,
      bevelSize: 0.08,
      bevelSegments: 3,
      curveSegments: 12,
    });
    casqueGeo.translate(0, 0, -0.11);
    const casque = new THREE.Mesh(casqueGeo, this.chameleonMat);
    casque.position.set(0.08, 0.08, 0);
    casque.castShadow = true;
    addNormalOutline(casque, 0.032);
    this.headGroup.add(casque);

    // Cute tiny nostril dots & friendly side smile curves
    const inkMat = toonMat(INK_COLOR);
    for (const side of [-1, 1]) {
      const nostril = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 8), inkMat);
      nostril.position.set(0.95, 0.02, side * 0.13);
      this.headGroup.add(nostril);

      const smileCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.96, -0.13, side * 0.05),
        new THREE.Vector3(0.76, -0.2, side * 0.26),
        new THREE.Vector3(0.46, -0.17, side * 0.34),
        new THREE.Vector3(0.32, -0.1, side * 0.33),
      ]);
      const smile = new THREE.Mesh(new THREE.TubeGeometry(smileCurve, 10, 0.024, 6, false), inkMat);
      this.headGroup.add(smile);

      // Iconic protruding conical eyelid turret (changes color with chameleon!)
      const turretGroup = new THREE.Group();
      turretGroup.position.set(0.32, 0.16, side * 0.36);
      turretGroup.rotation.set(side * 0.08, side * 0.18, 0);
      this.headGroup.add(turretGroup);

      const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.33, 0.32, 14), this.chameleonMat);
      turret.rotation.x = side * Math.PI * 0.5;
      turret.position.z = side * 0.08;
      turret.castShadow = true;
      addInkOutline(turret, 1.075);
      turretGroup.add(turret);

      const turretLip = new THREE.Mesh(new THREE.TorusGeometry(0.175, 0.042, 8, 14), this.chameleonMat);
      turretLip.position.z = side * 0.23;
      addInkOutline(turretLip, 1.08);
      turretGroup.add(turretLip);

      // Independent swiveling white eyeball + glossy dark pupil + sparkle dot
      const eyePivot = new THREE.Group();
      eyePivot.position.set(0, 0, side * 0.2);
      turretGroup.add(eyePivot);

      const eyeball = new THREE.Mesh(new THREE.SphereGeometry(0.168, 12, 12), toonMat(0xffffff));
      eyePivot.add(eyeball);

      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.082, 10, 10), inkMat);
      pupil.position.set(0.04, 0, side * 0.13);
      eyePivot.add(pupil);

      const sparkle = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 6), toonMat(0xffffff));
      sparkle.position.set(0.085, 0.055, side * 0.185);
      eyePivot.add(sparkle);

      this.eyePivots.push(eyePivot);
    }

    // Happy pink curling tongue flick (hidden until painted right!)
    this.tongueGroup.position.set(0.92, -0.14, 0);
    const tongueMat = toonMat(TONGUE_COLOR);
    const tongueCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.45, -0.02, 0),
      new THREE.Vector3(0.92, 0.12, 0),
      new THREE.Vector3(1.18, 0.34, 0),
      new THREE.Vector3(1.06, 0.44, 0),
    ]);
    const tongueStem = new THREE.Mesh(createTaperedTube(tongueCurve, 16, 8, 0.055, 0.075), tongueMat);
    addNormalOutline(tongueStem, 0.018);
    const tongueTip = new THREE.Mesh(new THREE.SphereGeometry(0.125, 10, 10), tongueMat);
    tongueTip.position.set(1.06, 0.44, 0);
    addInkOutline(tongueTip, 1.12);
    this.tongueGroup.add(tongueStem, tongueTip);
    this.tongueGroup.visible = false;
    this.headGroup.add(this.tongueGroup);

    // True 1.8-turn Archimedean spiral tail arching smoothly from rump and curling inward
    const tailAnchor = new THREE.Vector3(-1.92, 0.72, 0);
    const tailPts: THREE.Vector3[] = [];
    // Smooth monotonic bridge from rump into top of spiral
    tailPts.push(new THREE.Vector3(-0.96 - tailAnchor.x, 1.02 - tailAnchor.y, 0));
    tailPts.push(new THREE.Vector3(-1.42 - tailAnchor.x, 1.24 - tailAnchor.y, 0));
    const spiralTurns = 1.8;
    const steps = 36;
    const rOuter = 0.56;
    const rInner = 0.095;
    const startAngle = Math.PI * 0.5;
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const angle = startAngle + u * spiralTurns * Math.PI * 2;
      const r = rOuter + (rInner - rOuter) * u;
      tailPts.push(new THREE.Vector3(Math.cos(angle) * r, Math.sin(angle) * r, 0));
    }
    const tailCurve = new THREE.CatmullRomCurve3(tailPts);
    const tailMesh = new THREE.Mesh(
      createTaperedTube(tailCurve, 52, 10, 0.21, 0.068),
      this.chameleonMat,
    );
    tailMesh.position.copy(tailAnchor);
    tailMesh.castShadow = true;
    addNormalOutline(tailMesh, 0.028);
    this.chameleonGroup.add(tailMesh);

    // Rounded tail tip cap
    const lastPt = tailPts[tailPts.length - 1];
    const tailCap = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 8), this.chameleonMat);
    tailCap.position.set(tailAnchor.x + lastPt.x, tailAnchor.y + lastPt.y, 0);
    addInkOutline(tailCap, 1.16);
    this.chameleonGroup.add(tailCap);

    // 4 cute bent grasping legs & C-shaped mitten feet hugging the branch
    for (const xPos of [-0.52, 0.56]) {
      for (const side of [-1, 1]) {
        const legCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(xPos, 0.62, side * 0.34),
          new THREE.Vector3(xPos + (xPos > 0 ? 0.1 : -0.1), 0.38, side * 0.48),
          new THREE.Vector3(xPos, 0.14, side * 0.22),
        ]);
        const leg = new THREE.Mesh(createTaperedTube(legCurve, 10, 8, 0.14, 0.105), this.chameleonMat);
        leg.castShadow = true;
        addNormalOutline(leg, 0.024);
        this.chameleonGroup.add(leg);

        // Zygodactyl mitten foot (outer gripping pad + top hugging toe)
        const outerToe = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), this.chameleonMat);
        outerToe.position.set(xPos, 0.06, side * 0.24);
        outerToe.scale.set(1.25, 0.72, 0.9);
        addInkOutline(outerToe, 1.1);
        const upperToe = new THREE.Mesh(new THREE.SphereGeometry(0.105, 8, 8), this.chameleonMat);
        upperToe.position.set(xPos + 0.06, 0.18, side * 0.12);
        upperToe.scale.set(1.1, 0.75, 1.15);
        addInkOutline(upperToe, 1.1);
        this.chameleonGroup.add(outerToe, upperToe);
      }
    }
  }

  private buildPaintbrush(): void {
    const brushTilt = new THREE.Group();
    brushTilt.rotation.set(0.2, 0.15, 0.55);
    this.brushGroup.add(brushTilt);

    // Chunky wooden handle
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.17, 1.45, 10), toonMat(0xc87d4b));
    handle.position.y = 0.65;
    handle.castShadow = true;
    addInkOutline(handle, 1.07);

    // Rounded handle knob
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), toonMat(0xc87d4b));
    knob.position.y = 1.38;
    addInkOutline(knob, 1.08);

    // Metal ferrule band
    const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.16, 0.28, 12), toonMat(0xe2e8f0));
    ferrule.position.y = -0.14;
    addInkOutline(ferrule, 1.07);

    // Plump painted bristle tip tinted to match mixed cauldron color
    const bristleBase = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), this.brushTipMat);
    bristleBase.position.y = -0.4;
    bristleBase.scale.set(1, 0.95, 1);
    bristleBase.castShadow = true;
    addInkOutline(bristleBase, 1.08);

    const bristleTip = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.42, 12), this.brushTipMat);
    bristleTip.position.y = -0.66;
    bristleTip.rotation.x = Math.PI;
    addInkOutline(bristleTip, 1.08);

    brushTilt.add(handle, knob, ferrule, bristleBase, bristleTip);
  }

  private getBrushCursor(hex: string): string {
    const cached = this.cursorCache.get(hex);
    if (cached) return cached;
    const svg = [
      '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">',
      '<g stroke="#1f1b3d" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">',
      '<path d="M27.5 3.5c1.4 1.4 1.2 3.8-.6 5.6L16.5 19.5l-4-4L22.9 5.1c1.8-1.8 3.2-3 4.6-1.6z" fill="#d98b4e"/>',
      '<path d="M12.5 15.5l4 4-3.1 3.1-4-4z" fill="#e2e8f0"/>',
      `<path d="M9.4 18.6l4 4c-1.5 3.2-5 5.4-9.6 6.2 1.2-4.6 2.8-8.1 5.6-10.2z" fill="${hex}"/>`,
      '<circle cx="9.2" cy="22.8" r="1.2" fill="#ffffff" stroke="none" opacity="0.75"/>',
      '</g>',
      '</svg>',
    ].join('');
    const cursor = `url("data:image/svg+xml,${encodeURIComponent(svg)}") 4 28, pointer`;
    this.cursorCache.set(hex, cursor);
    return cursor;
  }

  private syncPaintVisuals(): void {
    const mixed = mix(this.bowl);
    const hex = mixed ? COLORS[mixed].hex : null;
    this.liquidMat.color.set(hex ?? NEUTRAL_LIQUID);
    this.brushTipMat.color.set(hex ?? NEUTRAL_COLOR);
  }

  enter(ctx: StationContext): void {
    this.ctx = ctx;
    this.active = true;
    this.banner.visible = false;
    this.hoveringChameleon = false;
    this.targets = generateRound(this.rng);
    this.index = 0;
    this.done = false;
    this.earned = [];
    this.startChameleon(false);
  }

  private resetAnimState(): void {
    this.happyTimer = 0;
    this.paintAnimTimer = 0;
    this.nudgeTimer = 0;
    this.resetColorAfterHappy = false;
    this.hoveringChameleon = false;
    this.hoverScale = 1;
    this.tongueGroup.visible = false;
    this.brushGroup.visible = false;
    this.chameleonGroup.scale.setScalar(1);
    this.chameleonGroup.position.set(0, this.chameleonBaseY, -1.6);
    this.chameleonGroup.rotation.set(0, 0, 0);
    this.headGroup.rotation.z = 0;
  }

  exit(): void {
    this.active = false;
    this.ctx = null;
    this.banner.visible = true;
    this.bowl = [];
    this.syncPaintVisuals();
    this.potGroups.forEach((g) => {
      g.position.y = 0;
    });
    this.resetAnimState();
  }

  private startChameleon(keepColor = false): void {
    this.bowl = [];
    this.mistakes = 0;
    this.message = null;
    this.chameleonName = pick(this.rng, CHAMELEONS);
    this.syncPaintVisuals();
    if (!keepColor) {
      this.chameleonMat.color.set(NEUTRAL_COLOR);
      this.resetColorAfterHappy = false;
    }
    const target = this.targets[this.index];
    speakEnglish(playfulClue(target, this.index, 'en', this.index), { mode: 'event', role: 'event' });
    this.renderHud();
  }

  private tapPot(pot: PotId): void {
    if (this.done || !this.ctx) return;
    this.bowl = togglePot(this.bowl, pot, MAX_POTS);
    playSfx('splash');
    this.syncPaintVisuals();
    speakEnglish(COLORS[pot].name.en, { mode: 'click' });
    this.message = null;
    this.renderHud();
  }

  private paint(): void {
    if (this.done || !this.ctx) return;
    const mixed = mix(this.bowl);
    if (!mixed) {
      playSfx('oops');
      this.nudgeTimer = 0.45;
      this.message = 'Toca primero un bote de pintura 🎨';
      speakEnglish('Pick a paint pot first!', { mode: 'event', role: 'event' });
      this.renderHud();
      return;
    }
    const hex = COLORS[mixed].hex;
    this.chameleonMat.color.set(hex);
    this.resetColorAfterHappy = false;
    this.paintAnimTimer = 0.55;
    const target = this.targets[this.index];
    if (mixed === target) {
      playSfx('levelUp');
      this.happyTimer = 1.15;
      const emoji = COLORS[target].emoji;
      this.earned.push(emoji);
      awardStationReward(this.ctx, (p) => {
        p.colors.painted += 1;
        if (!p.colors.colours.includes(emoji)) p.colors.colours.push(emoji);
      });
      this.index += 1;
      if (this.index >= ROUND_LENGTH) {
        this.done = true;
        this.bowl = [];
        this.syncPaintVisuals();
        finishStationRound(this.ctx);
      } else {
        this.resetColorAfterHappy = true;
        this.startChameleon(true);
        this.message = `🎨 ¡Perfecto! ${COLORS[target].name.es} listo.`;
      }
    } else {
      this.mistakes += 1;
      playSfx('oops');
      const fb = mixFeedback(mixed, this.rng);
      const advice = diagnoseColorMistake(target, this.bowl);
      this.message = fb.es;
      speakEnglish(this.mistakes >= 2 ? advice.hint : fb.en, { mode: 'event', role: 'event' });
    }
    this.renderHud();
  }

  private clearBowl(): void {
    this.bowl = [];
    this.resetColorAfterHappy = false;
    this.syncPaintVisuals();
    this.chameleonMat.color.set(NEUTRAL_COLOR);
    playSfx('remove');
    this.message = null;
    this.renderHud();
  }

  private renderHud(): void {
    if (!this.ctx || !this.active) return;
    const ctx = this.ctx;
    if (this.done) {
      renderStationHud(ctx.hudRoot, {
        stationId: this.id,
        earned: this.earned,
        title: '🎨 Atelier Camaleón',
        noun: 'Camaleón',
        index: ROUND_LENGTH,
        total: ROUND_LENGTH,
        onExit: () => ctx.exitStation(),
        endCard: {
          title: '🌈 ¡Galería completa!',
          art: h('p', { class: 'big-emoji' }, this.earned.join(' ')),
          body: `¡Pintaste ${ROUND_LENGTH} camaleones preciosos!`,
          againLabel: 'Pintar de nuevo',
          againVoice: 'Paint again',
          onAgain: () => {
            this.resetAnimState();
            this.targets = generateRound(this.rng);
            this.index = 0;
            this.done = false;
            this.earned = [];
            this.startChameleon(false);
          },
          onBreakChange: () => this.renderHud(),
        },
      });
      return;
    }

    const target = this.targets[this.index];
    const bowlEmojis = this.bowl.map((p) => COLORS[p].emoji).join(' + ');
    const chipText = this.bowl.length > 0
      ? `🖌️ ¡Toca el camaleón para pintar! (${bowlEmojis})`
      : '🎨 Toca los botes para mezclar';

    renderStationHud(ctx.hudRoot, {
      stationId: this.id,
      earned: this.earned,
      title: '🎨 Atelier Camaleón',
      noun: 'Camaleón',
      index: this.index,
      total: ROUND_LENGTH,
      bubble: {
        emoji: this.chameleonName.emoji,
        name: this.chameleonName.name.es,
        englishName: this.chameleonName.name.en,
        text: playfulClue(target, this.index, 'es', this.index),
        englishText: playfulClue(target, this.index, 'en', this.index),
        extra: h('p', { class: 'st-hud__chip' }, chipText),
      },
      message: this.message,
      actions: [
        ...POTS.map((p) => Button(`${COLORS[p].emoji} ${COLORS[p].name.es}`, { variant: 'ghost', onClick: () => this.tapPot(p) })),
        Button('🫧 Vaciar', { variant: 'ghost', onClick: () => this.clearBowl() }),
        Button('🎨 Pintar', { variant: 'primary', large: true, disabled: this.bowl.length === 0, onClick: () => this.paint() }),
      ],
      onExit: () => ctx.exitStation(),
    });
  }

  private raycastTargets(raycaster: THREE.Raycaster): { type: 'pot'; pot: PotId } | { type: 'chameleon' } | null {
    const targets: THREE.Object3D[] = [...this.potGroups.values(), this.chameleonGroup];
    const hits = raycaster.intersectObjects(targets, true);
    if (hits.length === 0) return null;
    const hitObj = hits[0].object;
    const pot = pickUserData<PotId>(hitObj, 'potId');
    if (pot) return { type: 'pot', pot };
    if (pickUserData<boolean>(hitObj, 'isChameleon')) return { type: 'chameleon' };
    return null;
  }

  getPointerCursor(raycaster: THREE.Raycaster): string | null {
    if (!this.active || this.done) return null;
    if (this.bowl.length > 0) {
      const mixed = mix(this.bowl);
      return this.getBrushCursor(mixed ? COLORS[mixed].hex : '#e2e8f0');
    }
    const target = this.raycastTargets(raycaster);
    return target ? 'pointer' : null;
  }

  onPointerMove(raycaster: THREE.Raycaster): string | null {
    if (!this.active || this.done) return null;
    const target = this.raycastTargets(raycaster);
    this.hoveringChameleon = target?.type === 'chameleon';
    if (!target) return null;
    if (target.type === 'pot') {
      return `${COLORS[target.pot].emoji} ${COLORS[target.pot].name.es}`;
    }
    if (this.bowl.length > 0) {
      const mixed = mix(this.bowl);
      return mixed ? `🖌️ Pintar camaleón de ${COLORS[mixed].name.es}!` : null;
    }
    return '🎨 Toca primero un bote de pintura';
  }

  onPointerClick(raycaster: THREE.Raycaster): boolean {
    if (!this.active || this.done) return false;
    const target = this.raycastTargets(raycaster);
    if (!target) return false;
    if (target.type === 'pot') {
      this.tapPot(target.pot);
      return true;
    }
    if (this.bowl.length > 0) {
      this.paint();
    } else if (this.happyTimer > 0) {
      return true;
    } else {
      playSfx('oops');
      this.nudgeTimer = 0.45;
      this.message = 'Toca primero un bote de pintura 🎨';
      speakEnglish('Pick a paint pot first!', { mode: 'event', role: 'event' });
      this.renderHud();
    }
    return true;
  }

  update(dt: number): void {
    this.animTime += dt;

    // Independent cute chameleon turret eye swiveling!
    if (this.eyePivots.length >= 2) {
      this.eyePivots[0].rotation.y = Math.sin(this.animTime * 1.9) * 0.24;
      this.eyePivots[0].rotation.x = Math.cos(this.animTime * 1.3) * 0.16;
      this.eyePivots[1].rotation.y = Math.cos(this.animTime * 1.4) * 0.24;
      this.eyePivots[1].rotation.x = Math.sin(this.animTime * 2.1) * 0.16;
    }

    // Chameleon animation: joyful bounce & tongue flick, playful nudge, or calm breathing
    if (this.happyTimer > 0) {
      this.happyTimer = Math.max(0, this.happyTimer - dt);
      const bounce = Math.abs(Math.sin(this.animTime * 12)) * 0.34;
      this.chameleonGroup.position.y = this.chameleonBaseY + bounce;
      this.chameleonGroup.rotation.y = Math.sin(this.animTime * 14) * 0.22;
      this.chameleonGroup.rotation.z = Math.sin(this.animTime * 18) * 0.08;
      this.headGroup.rotation.z = Math.sin(this.animTime * 16) * 0.12;

      // Flick pink curling tongue out playfully!
      this.tongueGroup.visible = true;
      const flick = Math.sin((1 - this.happyTimer / 1.15) * Math.PI * 2.2);
      this.tongueGroup.scale.set(Math.max(0.15, Math.abs(flick)), 1, 1);

      if (this.happyTimer === 0) {
        this.tongueGroup.visible = false;
        this.headGroup.rotation.z = 0;
        if (this.resetColorAfterHappy && !this.done) {
          this.resetColorAfterHappy = false;
          this.chameleonMat.color.set(NEUTRAL_COLOR);
        }
      }
    } else if (this.nudgeTimer > 0) {
      this.nudgeTimer = Math.max(0, this.nudgeTimer - dt);
      const p = Math.sin((this.nudgeTimer / 0.45) * Math.PI * 3);
      this.chameleonGroup.position.y = this.chameleonBaseY + Math.abs(p) * 0.18;
      this.chameleonGroup.rotation.y = p * 0.16;
      this.chameleonGroup.rotation.z = p * 0.05;
      this.tongueGroup.visible = false;
    } else {
      this.chameleonGroup.position.y = this.chameleonBaseY + Math.sin(this.animTime * 2) * 0.03;
      this.chameleonGroup.rotation.y = Math.sin(this.animTime * 0.65) * 0.14;
      this.chameleonGroup.rotation.z = Math.sin(this.animTime * 1.1) * 0.02;
      this.headGroup.rotation.z = Math.sin(this.animTime * 1.4) * 0.045;
      this.tongueGroup.visible = false;
    }

    // Subtle inviting scale pulse when hovering over the chameleon with paint loaded
    const wantPulse = this.hoveringChameleon && this.bowl.length > 0 && !this.done;
    const targetScale = wantPulse ? 1.055 + Math.sin(this.animTime * 10) * 0.022 : 1;
    this.hoverScale += (targetScale - this.hoverScale) * Math.min(1, dt * 12);
    this.chameleonGroup.scale.setScalar(this.hoverScale);

    // Floating 3D paintbrush beside the cauldron & sweep animation on paint
    const showBrush = this.active && (this.bowl.length > 0 || this.paintAnimTimer > 0) && !this.done;
    this.brushGroup.visible = showBrush;
    if (this.paintAnimTimer > 0) {
      this.paintAnimTimer = Math.max(0, this.paintAnimTimer - dt);
      const t = 1 - this.paintAnimTimer / 0.55; // 0 -> 1
      const sweep = Math.sin(t * Math.PI);
      this.brushGroup.position.set(
        THREE.MathUtils.lerp(this.brushBasePos.x, 0.25, sweep),
        THREE.MathUtils.lerp(this.brushBasePos.y, 2.75, sweep),
        THREE.MathUtils.lerp(this.brushBasePos.z, -1.05, sweep),
      );
      this.brushGroup.rotation.set(sweep * 0.35, -sweep * 0.4, Math.sin(t * Math.PI * 3) * 0.28);
    } else if (showBrush) {
      this.brushGroup.position.set(
        this.brushBasePos.x,
        this.brushBasePos.y + Math.sin(this.animTime * 3.2) * 0.14,
        this.brushBasePos.z,
      );
      this.brushGroup.rotation.set(0, Math.sin(this.animTime * 1.6) * 0.22, Math.sin(this.animTime * 2.4) * 0.08);
    }

    // Active paint pots bob up gently
    this.potGroups.forEach((g, potId) => {
      const active = this.active && this.bowl.includes(potId);
      g.position.y = active ? 0.28 + Math.sin(this.animTime * 5) * 0.06 : 0;
    });
  }
}
