import * as THREE from 'three';
import {
  CHEFS,
  dishComplimentEs,
  DISHES,
  LIQUIDS,
  quartersBadge,
  type Dish,
  type Ingredient,
  type VerbId,
} from '../../games/recipe/logic';
import { mulberry32, pick, shuffle } from '../../shared/rng';
import { playSfx } from '../../shared/sfx';
import { speakEnglish } from '../../shared/voice';
import { Button } from '../../ui/components';
import { h } from '../../ui/dom';
import { LANDMARK_PADS, type CollisionWorld } from '../engine/terrain';
import {
  addInkOutline,
  createCanvasBadgeTexture,
  createSignSprite,
  disposeObjectTree,
  drawBadgeToCanvas,
  toonMat,
} from '../engine/toonMaterials';
import {
  canCutBoard,
  checkKitchenPot,
  cutBoardPieces,
  formatBoardBadgeEs,
  formatPotSummaryEs,
  generateKitchenRecipe,
  KITCHEN_RECIPES_PER_ROUND,
  KITCHEN_VERBS,
  kitchenRecipeSpeech,
  portionSpokenEn,
  type BoardPortion,
  type KitchenRecipe,
} from './recipe3dLogic';
import {
  awardStationReward,
  clearGroup,
  finishStationRound,
  makeStationSeed,
  pickUserData,
  renderStationHud,
  type StationContext,
  type WorldGameStation,
} from './stationBase';

const COUNTER_TOP_Y = 1.46;
const BOARD_SLAB_H = 0.18;
const BOARD_POS = new THREE.Vector3(0.75, COUNTER_TOP_Y, 0.72);
const POT_POS = new THREE.Vector3(3.65, COUNTER_TOP_Y, 0.35);
const UP_AXIS = new THREE.Vector3(0, 1, 0);

interface BoardPiece {
  size: BoardPortion;
  slot: number;
}

interface IngredientPalette {
  outer: number;
  inner: number;
}

const INGREDIENT_PALETTES: Record<string, IngredientPalette> = {
  strawberry: { outer: 0xe83b5c, inner: 0xffb3c1 },
  banana: { outer: 0xf6d548, inner: 0xfff6c2 },
  lemon: { outer: 0xffdd33, inner: 0xfff9a6 },
  honey: { outer: 0xe89b1e, inner: 0xffd26a },
  cocoa: { outer: 0x6b3e26, inner: 0x9c6644 },
  egg: { outer: 0xfaf2e1, inner: 0xffc83d },
  tomato: { outer: 0xe53935, inner: 0xff8a80 },
  cheese: { outer: 0xf59e0b, inner: 0xfde68a },
  carrot: { outer: 0xf97316, inner: 0xfdba74 },
  lettuce: { outer: 0x22c55e, inner: 0x86efac },
  corn: { outer: 0xeab308, inner: 0xfef08a },
  mushroom: { outer: 0xc2a88d, inner: 0xf5ede3 },
};

const DEFAULT_PALETTE: IngredientPalette = { outer: 0xf59e0b, inner: 0xfde68a };

interface PotHistoryEntry {
  ingId: string;
  quarters: BoardPortion;
}

interface FlyingSlice {
  mesh: THREE.Group;
  start: THREE.Vector3;
  end: THREE.Vector3;
  elapsed: number;
  duration: number;
}

/** Builds a solid cylinder wedge with closed flat inner cut planes so halves/quarters never look hollow. */
function makeSolidWedge(
  radius: number,
  height: number,
  thetaStart: number,
  thetaLength: number,
  palette: IngredientPalette,
  highlighted: boolean,
): THREE.Group {
  const group = new THREE.Group();
  const outerMat = toonMat(palette.outer, {
    emissive: highlighted ? 0xffffff : 0x000000,
    emissiveIntensity: highlighted ? 0.14 : 0,
  });
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, height, 18, 1, false, thetaStart, thetaLength),
    outerMat,
  );
  body.castShadow = true;
  body.receiveShadow = true;
  addInkOutline(body, 1.05);
  group.add(body);

  if (thetaLength < Math.PI * 2 - 0.01) {
    const innerMat = toonMat(palette.inner, { side: THREE.DoubleSide });
    const makeCutFace = (angle: number) => {
      // Three.js CylinderGeometry places theta=0 along +Z, rotating CCW around +Y (x = sin(t), z = cos(t)).
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(radius, height), innerMat);
      plane.position.set(Math.sin(angle) * (radius * 0.5), 0, Math.cos(angle) * (radius * 0.5));
      plane.rotation.y = angle - Math.PI / 2;
      group.add(plane);
    };
    makeCutFace(thetaStart);
    makeCutFace(thetaStart + thetaLength);
  } else {
    const topDisc = new THREE.Mesh(
      new THREE.CircleGeometry(radius * 0.72, 18),
      toonMat(palette.inner),
    );
    topDisc.rotation.x = -Math.PI / 2;
    topDisc.position.y = height / 2 + 0.008;
    group.add(topDisc);
  }

  return group;
}

export class RecipeStation3D implements WorldGameStation {
  readonly id = 'recipe' as const;
  readonly title = 'Cocina del Bosque';
  readonly emoji = '🍳';
  readonly position: THREE.Vector3;
  readonly interactRadius = 7.8;
  readonly cameraPos: THREE.Vector3;
  readonly cameraLookAt: THREE.Vector3;
  readonly group = new THREE.Group();

  private readonly rng = mulberry32(makeStationSeed(0x2113));
  private ctx: StationContext | null = null;
  private active = false;
  private index = 0;
  private roundDishes: Dish[] = [];
  private recipe: KitchenRecipe = generateKitchenRecipe(this.rng, 0);
  private chef: (typeof CHEFS)[number] = CHEFS[0];
  private selectedIngId: string | null = null;
  private boardPieces: BoardPiece[] = [];
  private pieceMeshes: THREE.Group[] = [];
  private pot: Record<string, number> = {};
  private history: PotHistoryEntry[] = [];
  private done = false;
  private earned: string[] = [];
  private message: string | null = null;
  private mistakes = 0;

  private readonly banner: THREE.Sprite;
  private readonly pantryGroup = new THREE.Group();
  private readonly pantryPlates = new Map<string, { group: THREE.Group; ring: THREE.Mesh; icon: THREE.Sprite }>();
  private readonly boardGroup = new THREE.Group();
  private readonly portionGroup = new THREE.Group();
  private readonly knifePivot = new THREE.Group();
  private readonly knifeBadge: THREE.Sprite;
  private readonly potGroup = new THREE.Group();
  private readonly potLiquid: THREE.Mesh;
  private readonly potLiquidMat = toonMat(0xd7ebff, { transparent: true, opacity: 0.94 });
  private readonly potBitsGroup = new THREE.Group();
  private readonly potBadgeCanvas: HTMLCanvasElement;
  private readonly potBadgeTex: THREE.CanvasTexture;
  private readonly potBadgeSprite: THREE.Sprite;
  private readonly flyingGroup = new THREE.Group();
  private readonly dragGroup = new THREE.Group();

  private readonly animTimeRef = { v: 0 };
  private knifeChopTimer = 0;
  private portionPopTimer = 0;
  private potBounceTimer = 0;
  private readonly flyingSlices: FlyingSlice[] = [];
  private dragPieceIdx: number | null = null;
  private dragMoved = false;
  private readonly dragStartLocal = new THREE.Vector3();
  private readonly dragCurrentLocal = new THREE.Vector3();
  private readonly dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly tmpWorldHit = new THREE.Vector3();

  constructor(collisions: CollisionWorld) {
    const pad = LANDMARK_PADS.recipe;
    this.position = new THREE.Vector3(pad.x, pad.height, pad.z);
    this.group.position.copy(this.position);
    this.cameraPos = new THREE.Vector3(pad.x, pad.height + 6.0, pad.z + 10.6);
    this.cameraLookAt = new THREE.Vector3(pad.x + 0.1, pad.height + 1.55, pad.z + 0.25);

    // Sturdy wide wooden kitchen counter
    const counter = new THREE.Mesh(new THREE.BoxGeometry(10.6, 1.3, 3.6), toonMat(0xb67b46));
    counter.position.set(0, 0.65, 0.2);
    counter.castShadow = true;
    counter.receiveShadow = true;
    addInkOutline(counter, 1.015);
    this.group.add(counter);

    // Cream countertop board (top surface strictly at y = COUNTER_TOP_Y = 1.46)
    const countertop = new THREE.Mesh(new THREE.BoxGeometry(10.9, 0.16, 3.9), toonMat(0xfffaf0));
    countertop.position.set(0, 1.38, 0.2);
    countertop.castShadow = true;
    countertop.receiveShadow = true;
    addInkOutline(countertop, 1.012);
    this.group.add(countertop);

    // Decorative front wood panel strip
    const frontTrim = new THREE.Mesh(new THREE.BoxGeometry(10.2, 0.22, 0.08), toonMat(0x8d5b34));
    frontTrim.position.set(0, 0.24, 2.01);
    this.group.add(frontTrim);

    // Warm cantilevered awning roof & sturdy back posts (keeps front view 100% open)
    const roof = new THREE.Mesh(new THREE.BoxGeometry(11.3, 0.34, 4.5), toonMat(0xff9e7d));
    roof.position.set(0, 4.9, 0.05);
    roof.rotation.x = 0.06;
    roof.castShadow = true;
    addInkOutline(roof, 1.012);
    this.group.add(roof);

    for (let i = 0; i < 9; i += 1) {
      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(1.18, 0.28, 0.16),
        toonMat(i % 2 === 0 ? 0xfffaf0 : 0xff7b54),
      );
      stripe.position.set((i - 4) * 1.24, 4.66, 2.26);
      this.group.add(stripe);
    }

    for (const sx of [-4.9, 4.9]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 4.9, 8), toonMat(0x8d5b34));
      post.position.set(sx, 2.45, -1.45);
      post.castShadow = true;
      addInkOutline(post, 1.04);
      this.group.add(post);
    }

    // Floating station banner (hidden while playing inside the station so it never collides with speech bubble)
    this.banner = createSignSprite('🍳 Cocina del Bosque', {
      bg: '#ffd6c9',
      fg: '#1f1b3d',
      width: 340,
      height: 80,
      fontSize: 34,
      worldWidth: 4.5,
    });
    this.banner.position.set(0, 5.55, -0.1);
    this.group.add(this.banner);

    // Pantry group resting solidly on the left surface of the countertop
    this.pantryGroup.position.set(-2.75, COUNTER_TOP_Y, 0.18);
    this.group.add(this.pantryGroup);

    // Chunky Wooden Cutting Board (front-center)
    this.boardGroup.position.copy(BOARD_POS);
    const boardSlab = new THREE.Mesh(new THREE.BoxGeometry(2.35, BOARD_SLAB_H, 1.9), toonMat(0xe7bc8a));
    boardSlab.position.y = BOARD_SLAB_H / 2;
    boardSlab.castShadow = true;
    boardSlab.receiveShadow = true;
    addInkOutline(boardSlab, 1.03);
    boardSlab.userData.stationPart = 'board';
    const boardHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, BOARD_SLAB_H, 12), toonMat(0xd4a36e));
    boardHandle.position.set(0, BOARD_SLAB_H / 2, -1.06);
    boardHandle.scale.set(1.2, 1, 1.15);
    addInkOutline(boardHandle, 1.04);
    boardHandle.userData.stationPart = 'board';
    this.boardGroup.add(boardSlab, boardHandle);

    // 3D Portion container seated directly on top of the cutting board
    this.portionGroup.position.set(-0.22, BOARD_SLAB_H, 0.12);
    this.boardGroup.add(this.portionGroup);

    // Cute 3D Toy Chef Knife pivoted on the right edge of the cutting board (tap to chop!)
    this.knifePivot.position.set(0.95, BOARD_SLAB_H + 0.42, -0.35);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.34, 1.05), toonMat(0xdbeafe));
    blade.position.set(0, -0.04, 0.56);
    blade.castShadow = true;
    addInkOutline(blade, 1.06);
    const bladeEdge = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.06, 1.04), toonMat(0xf8fafc));
    bladeEdge.position.set(0, -0.2, 0.56);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.48, 8), toonMat(0x6b3e26));
    handle.rotation.x = Math.PI / 2;
    handle.position.set(0, 0.02, -0.18);
    addInkOutline(handle, 1.06);
    const knifeHit = new THREE.Mesh(
      new THREE.BoxGeometry(0.85, 1.05, 1.65),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
    );
    knifeHit.position.set(0, 0.05, 0.35);
    this.knifeBadge = createSignSprite('🔪', {
      bg: '#fffaf0',
      fg: '#1f1b3d',
      width: 96,
      height: 96,
      shape: 'circle',
      fontSize: 54,
      worldWidth: 0.72,
    });
    this.knifeBadge.position.set(0.05, 0.62, 0.32);
    this.knifeBadge.renderOrder = 6;
    this.knifeBadge.visible = false;
    this.knifePivot.add(blade, bladeEdge, handle, knifeHit, this.knifeBadge);
    this.knifePivot.rotation.set(-0.32, 0.14, 0.08);
    this.knifePivot.userData.stationPart = 'knife';
    this.boardGroup.add(this.knifePivot);

    this.group.add(this.boardGroup);

    // Cheerful 3D Cooking Pot (Olla) on the right side of the countertop (open-ended so rising soup is visible!)
    this.potGroup.position.copy(POT_POS);
    const potBodyGeo = new THREE.CylinderGeometry(1.12, 0.96, 1.48, 22, 1, true);
    const potBody = new THREE.Mesh(potBodyGeo, toonMat(0x5b3df5));
    potBody.position.y = 0.74;
    potBody.castShadow = true;
    potBody.receiveShadow = true;
    addInkOutline(potBody, 1.035);
    const potInnerWall = new THREE.Mesh(
      new THREE.CylinderGeometry(1.06, 0.92, 1.46, 22, 1, true),
      toonMat(0x2d1f6e, { side: THREE.BackSide }),
    );
    potInnerWall.position.y = 0.73;
    const potFloor = new THREE.Mesh(new THREE.CircleGeometry(0.95, 22), toonMat(0x2d1f6e));
    potFloor.rotation.x = -Math.PI / 2;
    potFloor.position.y = 0.04;
    const potRim = new THREE.Mesh(new THREE.TorusGeometry(1.09, 0.09, 8, 24), toonMat(0xe2e8f0));
    potRim.rotation.x = Math.PI / 2;
    potRim.position.y = 1.46;
    addInkOutline(potRim, 1.05);
    for (const sx of [-1.14, 1.14]) {
      const potHandle = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.065, 8, 16), toonMat(0xfbbf24));
      potHandle.position.set(sx, 1.05, 0);
      potHandle.rotation.y = Math.PI / 2;
      addInkOutline(potHandle, 1.07);
      this.potGroup.add(potHandle);
    }
    this.potLiquid = new THREE.Mesh(new THREE.CylinderGeometry(0.96, 0.92, 0.14, 20), this.potLiquidMat);
    this.potLiquid.position.y = 0.48;
    this.potBitsGroup.position.y = 0.56;

    const potHit = new THREE.Mesh(
      new THREE.CylinderGeometry(1.28, 1.12, 1.85, 16),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
    );
    potHit.position.y = 0.92;
    potHit.userData.stationPart = 'pot';

    this.potBadgeCanvas = document.createElement('canvas');
    drawBadgeToCanvas(this.potBadgeCanvas, '🍲 0', { bg: '#fffaf0', fg: '#1f1b3d', width: 260, height: 84, fontSize: 38 });
    this.potBadgeTex = new THREE.CanvasTexture(this.potBadgeCanvas);
    this.potBadgeTex.colorSpace = THREE.SRGBColorSpace;
    this.potBadgeTex.needsUpdate = true;

    this.potBadgeSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.potBadgeTex,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.potBadgeSprite.scale.set(2.25, 0.74, 1);
    this.potBadgeSprite.position.set(0, 2.26, 0);
    this.potBadgeSprite.renderOrder = 6;

    this.potGroup.add(potBody, potInnerWall, potFloor, potRim, this.potLiquid, this.potBitsGroup, potHit, this.potBadgeSprite);
    this.potGroup.userData.stationPart = 'pot';
    this.group.add(this.potGroup);

    // Flying tossed pieces & live dragged slice preview
    this.group.add(this.flyingGroup, this.dragGroup);

    collisions.addCircle(pad.x, pad.z + 0.2, 3.8);
  }

  enter(ctx: StationContext): void {
    this.ctx = ctx;
    this.active = true;
    this.banner.visible = false;
    this.index = 0;
    this.done = false;
    this.earned = [];
    this.roundDishes = shuffle(this.rng, DISHES).slice(0, KITCHEN_RECIPES_PER_ROUND);
    this.startRecipe();
  }

  exit(): void {
    this.active = false;
    this.banner.visible = true;
    this.ctx = null;
    this.selectedIngId = null;
    this.boardPieces = [];
    this.cancelDrag();
    this.rebuildPortion();
    this.clearFlyingSlices();
  }

  private clearFlyingSlices(): void {
    this.flyingSlices.length = 0;
    clearGroup(this.flyingGroup);
  }

  private cancelDrag(): void {
    if (this.dragPieceIdx !== null && this.pieceMeshes[this.dragPieceIdx]) {
      this.pieceMeshes[this.dragPieceIdx].visible = true;
    }
    this.dragPieceIdx = null;
    this.dragMoved = false;
    clearGroup(this.dragGroup);
  }

  private boardSizes(): BoardPortion[] {
    return this.boardPieces.map((p) => p.size);
  }

  private startRecipe(initialMessage: string | null = null): void {
    this.recipe = generateKitchenRecipe(this.rng, this.index, this.roundDishes[this.index]);
    this.chef = pick(this.rng, CHEFS);
    this.selectedIngId = null;
    this.boardPieces = [];
    this.pot = {};
    this.history = [];
    this.mistakes = 0;
    this.message = initialMessage;
    this.cancelDrag();
    this.clearFlyingSlices();
    this.potLiquidMat.color.set(LIQUIDS[this.recipe.dish.liquid].color);
    this.rebuildPantry();
    this.rebuildPortion();
    this.rebuildPotVisuals();
    speakEnglish(kitchenRecipeSpeech(this.recipe, 'en', this.index), { mode: 'event', role: 'event' });
    this.renderHud();
  }

  private getSelectedIngredient(): Ingredient | null {
    if (!this.selectedIngId) return null;
    return this.recipe.pantry.find((i) => i.id === this.selectedIngId) ?? null;
  }

  private hasBoardPieces(): boolean {
    return this.getSelectedIngredient() !== null && this.boardPieces.length > 0;
  }

  private rebuildPantry(): void {
    clearGroup(this.pantryGroup);
    this.pantryPlates.clear();

    this.recipe.pantry.forEach((ing, idx) => {
      const g = new THREE.Group();
      const row = idx < 3 ? 0 : 1;
      const col = idx % 3;
      g.position.set((col - 1) * 1.55, 0, (row - 0.5) * 1.5);

      const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.56, 0.12, 16), toonMat(0xfffaf0));
      plate.position.y = 0.06;
      plate.castShadow = true;
      plate.receiveShadow = true;
      addInkOutline(plate, 1.03);

      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.66, 0.05, 8, 24), toonMat(0xf59e0b));
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.045;
      ring.visible = false;

      const palette = INGREDIENT_PALETTES[ing.id] ?? DEFAULT_PALETTE;
      const puck = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.3, 0.12, 14), toonMat(palette.outer));
      puck.position.y = 0.16;
      addInkOutline(puck, 1.05);

      const icon = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: createCanvasBadgeTexture(ing.emoji, { bg: '#ffffff', width: 120, height: 120, shape: 'circle', fontSize: 66 }),
          transparent: true,
        }),
      );
      icon.scale.set(0.88, 0.88, 1);
      icon.position.y = 0.68;
      icon.renderOrder = 4;

      const plateHit = new THREE.Mesh(
        new THREE.CylinderGeometry(0.72, 0.72, 1.1, 12),
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
      );
      plateHit.position.y = 0.55;

      g.add(plate, ring, puck, icon, plateHit);
      g.userData.ingId = ing.id;
      this.pantryPlates.set(ing.id, { group: g, ring, icon });
      this.pantryGroup.add(g);
    });
  }

  private getPieceLayout(piece: BoardPiece): {
    x: number;
    z: number;
    thetaStart: number;
    thetaLength: number;
  } {
    if (piece.size === 4) {
      return { x: 0, z: 0, thetaStart: 0, thetaLength: Math.PI * 2 };
    }
    if (piece.size === 2) {
      if (piece.slot === 0) return { x: 0.15, z: 0.03, thetaStart: 0, thetaLength: Math.PI };
      return { x: -0.15, z: -0.02, thetaStart: Math.PI, thetaLength: Math.PI };
    }
    const angles = [0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2];
    const start = angles[piece.slot % angles.length];
    const mid = start + Math.PI / 4;
    return {
      x: Math.sin(mid) * 0.16,
      z: Math.cos(mid) * 0.16,
      thetaStart: start,
      thetaLength: Math.PI / 2,
    };
  }

  private rebuildPortion(): void {
    clearGroup(this.portionGroup);
    this.pieceMeshes = [];
    const ing = this.getSelectedIngredient();

    if (!ing || this.boardPieces.length === 0) {
      this.knifeBadge.visible = false;
      const hint = createSignSprite('Toca un plato', {
        bg: '#fffaf0',
        fg: '#1f1b3d',
        width: 240,
        height: 76,
        fontSize: 30,
        worldWidth: 1.75,
      });
      hint.position.set(0, 0.56, 0);
      hint.raycast = () => {};
      this.portionGroup.add(hint);
      return;
    }

    const sizes = this.boardSizes();
    this.knifeBadge.visible = canCutBoard(sizes);
    const palette = INGREDIENT_PALETTES[ing.id] ?? DEFAULT_PALETTE;
    const radius = 0.54;
    const height = 0.36;

    this.boardPieces.forEach((piece, idx) => {
      const lay = this.getPieceLayout(piece);
      const wedge = makeSolidWedge(radius, height, lay.thetaStart, lay.thetaLength, palette, true);
      wedge.position.set(lay.x, height / 2 + 0.02, lay.z);
      wedge.userData.boardPieceIndex = idx;
      this.pieceMeshes.push(wedge);
      this.portionGroup.add(wedge);
    });

    const badge = createSignSprite(formatBoardBadgeEs(sizes, ing.emoji), {
      bg: this.boardPieces[0].size === 4 ? '#fffaf0' : '#fef3c7',
      fg: '#1f1b3d',
      width: 240,
      height: 82,
      fontSize: 38,
      worldWidth: 1.65,
    });
    badge.position.set(0, 0.98, 0);
    badge.renderOrder = 6;
    badge.raycast = () => {};
    this.portionGroup.add(badge);
  }

  private rebuildPotVisuals(): void {
    clearGroup(this.potBitsGroup);
    const items: { ingId: string; emoji: string; palette: IngredientPalette }[] = [];
    for (const ing of this.recipe.pantry) {
      const q = this.pot[ing.id] ?? 0;
      if (q > 0) {
        const count = Math.min(3, Math.max(1, Math.ceil(q / 4)));
        for (let k = 0; k < count; k += 1) {
          items.push({ ingId: ing.id, emoji: ing.emoji, palette: INGREDIENT_PALETTES[ing.id] ?? DEFAULT_PALETTE });
        }
      }
    }

    items.slice(0, 8).forEach((item, idx) => {
      const angle = (idx / Math.max(1, Math.min(8, items.length))) * Math.PI * 2 + 0.4;
      const dist = idx % 2 === 0 ? 0.42 : 0.64;
      const bit = new THREE.Mesh(
        new THREE.SphereGeometry(0.16, 10, 8),
        toonMat(item.palette.outer),
      );
      bit.position.set(Math.cos(angle) * dist, 0.06, Math.sin(angle) * dist);
      bit.scale.set(1.15, 0.65, 1.0);
      addInkOutline(bit, 1.08);
      bit.userData.phase = idx * 1.1;
      this.potBitsGroup.add(bit);
    });

    const summary = this.recipe.pantry
      .filter((ing) => (this.pot[ing.id] ?? 0) > 0)
      .map((ing) => `${ing.emoji}${quartersBadge(this.pot[ing.id])}`)
      .join(' ');
    const badgeText = summary ? `🍲 ${summary}` : '🍲 0';
    drawBadgeToCanvas(this.potBadgeCanvas, badgeText, {
      bg: '#fffaf0',
      fg: '#1f1b3d',
      width: 260,
      height: 84,
      fontSize: summary.length > 10 ? 30 : 38,
    });
    this.potBadgeTex.needsUpdate = true;
  }

  private selectIngredient(id: string): void {
    if (!this.active || this.done) return;
    const ing = this.recipe.pantry.find((i) => i.id === id);
    if (!ing) return;
    this.cancelDrag();
    this.selectedIngId = id;
    this.boardPieces = [{ size: 4, slot: 0 }];
    this.portionPopTimer = 0.24;
    playSfx('pop');
    speakEnglish(ing.name.en, { mode: 'click' });
    this.message = null;
    this.rebuildPortion();
    this.renderHud();
  }

  private cutCurrentPortion(): void {
    if (!this.active || this.done) return;
    const ing = this.getSelectedIngredient();
    if (!ing || this.boardPieces.length === 0) {
      playSfx('step');
      this.message = 'Primero toca un ingrediente de los platos de la mesa.';
      this.renderHud();
      return;
    }

    const nextSizes = cutBoardPieces(this.boardSizes());
    if (!nextSizes) {
      playSfx('step');
      this.portionPopTimer = 0.24;
      this.message = '¡Ya está en ¼! Toca los trozos o la olla para echarlos.';
      this.renderHud();
      return;
    }

    this.cancelDrag();
    // Preserve physical side slots when cutting: whole -> [right(0), left(1)], right half -> [0, 1], left half -> [2, 3]
    const nextPieces: BoardPiece[] = [];
    for (const p of this.boardPieces) {
      if (p.size === 4) {
        nextPieces.push({ size: 2, slot: 0 }, { size: 2, slot: 1 });
      } else if (p.size === 2) {
        const base = p.slot === 0 ? 0 : 2;
        nextPieces.push({ size: 1, slot: base }, { size: 1, slot: base + 1 });
      } else {
        nextPieces.push(p);
      }
    }
    this.boardPieces = nextPieces;
    this.knifeChopTimer = 0.26;
    this.portionPopTimer = 0.24;
    playSfx('tick');
    speakEnglish(portionSpokenEn(nextSizes[0]), { mode: 'click' });
    this.message = null;
    this.rebuildPortion();
    this.renderHud();
  }

  private spawnFlyingSlice(
    ing: Ingredient,
    quarters: BoardPortion,
    startLocal?: THREE.Vector3,
    thetaStart = 0,
  ): void {
    const palette = INGREDIENT_PALETTES[ing.id] ?? DEFAULT_PALETTE;
    const thetaLength = (quarters / 4) * Math.PI * 2;
    const mesh = makeSolidWedge(0.36, 0.22, thetaStart, thetaLength, palette, true);
    const start = startLocal
      ? startLocal.clone()
      : new THREE.Vector3(BOARD_POS.x - 0.22, BOARD_POS.y + BOARD_SLAB_H + 0.36, BOARD_POS.z + 0.12);
    const end = new THREE.Vector3(POT_POS.x, POT_POS.y + 1.32, POT_POS.z);
    mesh.position.copy(start);
    this.flyingGroup.add(mesh);
    this.flyingSlices.push({ mesh, start, end, elapsed: 0, duration: 0.34 });
  }

  private addPieceToPot(pieceIndex = 0, fromLocal?: THREE.Vector3): void {
    if (!this.active || this.done) return;
    this.cancelDrag();
    const ing = this.getSelectedIngredient();
    if (!ing || this.boardPieces.length === 0) {
      playSfx('step');
      this.message = 'Primero toca un ingrediente de los platos de la mesa.';
      this.renderHud();
      return;
    }

    const idx = Math.max(0, Math.min(pieceIndex, this.boardPieces.length - 1));
    const piece = this.boardPieces[idx];
    const lay = this.getPieceLayout(piece);
    const startPos = fromLocal ?? new THREE.Vector3(
      BOARD_POS.x - 0.22 + lay.x,
      BOARD_POS.y + BOARD_SLAB_H + 0.32,
      BOARD_POS.z + 0.12 + lay.z,
    );

    // Physically remove ONLY this piece from the board so the remaining pieces stay in their exact spots!
    this.boardPieces.splice(idx, 1);
    this.pot[ing.id] = (this.pot[ing.id] ?? 0) + piece.size;
    this.history.push({ ingId: ing.id, quarters: piece.size });
    this.spawnFlyingSlice(ing, piece.size, startPos, lay.thetaStart);
    playSfx('splash');
    speakEnglish(portionSpokenEn(piece.size), { mode: 'click' });

    this.portionPopTimer = 0.24;
    this.potBounceTimer = 0.28;
    this.message = null;
    this.rebuildPortion();
    this.rebuildPotVisuals();
    this.renderHud();
  }

  private undoLastAddition(): void {
    if (!this.active || this.done) return;
    const last = this.history.pop();
    if (!last) return;
    const next = (this.pot[last.ingId] ?? 0) - last.quarters;
    if (next <= 0) {
      delete this.pot[last.ingId];
    } else {
      this.pot[last.ingId] = next;
    }
    playSfx('remove');
    this.potBounceTimer = 0.18;
    this.message = null;
    this.rebuildPotVisuals();
    this.renderHud();
  }

  private emptyPot(): void {
    if (!this.active || this.done) return;
    this.pot = {};
    this.history = [];
    this.clearFlyingSlices();
    playSfx('remove');
    this.potBounceTimer = 0.22;
    this.message = null;
    this.rebuildPotVisuals();
    this.renderHud();
  }

  private finishWithVerb(verbId: VerbId): void {
    if (this.done || !this.ctx) return;
    const res = checkKitchenPot(this.recipe, this.pot, verbId, this.rng);
    if (res.ok) {
      playSfx('levelUp');
      this.potBounceTimer = 0.45;
      const emoji = this.recipe.dish.emoji;
      this.earned.push(emoji);
      awardStationReward(this.ctx, (p) => {
        p.recipe.cooked += 1;
        if (!p.recipe.dishes.includes(emoji)) p.recipe.dishes.push(emoji);
      });
      this.index += 1;
      if (this.index >= KITCHEN_RECIPES_PER_ROUND) {
        this.cancelDrag();
        this.done = true;
        finishStationRound(this.ctx);
      } else {
        const comp = dishComplimentEs(this.recipe.dish);
        this.startRecipe(`🎉 ¡Qué ${comp}! Siguiente receta.`);
        return;
      }
    } else {
      this.mistakes += 1;
      playSfx('oops');
      this.message = res.reason.es;
      speakEnglish(this.mistakes >= 2 ? res.hintEn : res.reason.en, { mode: 'event', role: 'event' });
    }
    this.renderHud();
  }

  private renderHud(): void {
    if (!this.ctx || !this.active) return;
    const ctx = this.ctx;
    if (this.done) {
      renderStationHud(ctx.hudRoot, {
        title: '🍳 Cocina del Bosque',
        noun: 'Receta',
        index: KITCHEN_RECIPES_PER_ROUND,
        total: KITCHEN_RECIPES_PER_ROUND,
        stationId: this.id,
        earned: this.earned,
        onExit: () => ctx.exitStation(),
        endCard: {
          title: '👨‍🍳 ¡Gran chef del bosque!',
          art: h('p', { class: 'big-emoji' }, this.earned.join(' ')),
          body: `Cocinaste ${KITCHEN_RECIPES_PER_ROUND} platos riquísimos.`,
          againLabel: 'Cocinar más',
          againVoice: 'Cook again',
          onAgain: () => {
            this.index = 0;
            this.done = false;
            this.earned = [];
            this.roundDishes = shuffle(this.rng, DISHES).slice(0, KITCHEN_RECIPES_PER_ROUND);
            this.startRecipe();
          },
          onBreakChange: () => this.renderHud(),
        },
      });
      return;
    }

    const selected = this.getSelectedIngredient();
    const hasPieces = selected !== null && this.boardPieces.length > 0;
    const sizes = this.boardSizes();
    const pieceSize = this.boardPieces[0]?.size;
    const cutLabel = !hasPieces
      ? '🔪 Cortar'
      : pieceSize === 4
        ? '🔪 Cortar (1 → 2×½)'
        : pieceSize === 2
          ? (this.boardPieces.length > 1 ? '🔪 Cortar (2×½ → 4×¼)' : '🔪 Cortar (½ → 2×¼)')
          : '🔪 En ¼';
    const addLabel = hasPieces && selected && pieceSize
      ? `🥣 Echar ${quartersBadge(pieceSize)} ${selected.emoji}`
      : '🥣 Echar';

    renderStationHud(ctx.hudRoot, {
      title: '🍳 Cocina del Bosque',
      noun: 'Receta',
      index: this.index,
      total: KITCHEN_RECIPES_PER_ROUND,
      stationId: this.id,
      earned: this.earned,
      bubble: {
        emoji: this.chef.emoji,
        name: this.chef.name.es,
        englishName: this.chef.name.en,
        text: kitchenRecipeSpeech(this.recipe, 'es', this.index),
        englishText: kitchenRecipeSpeech(this.recipe, 'en', this.index),
        extra: h('p', { class: 'st-hud__chip' }, formatPotSummaryEs(this.pot, this.recipe.pantry)),
      },
      message: this.message,
      actions: [
        Button(cutLabel, {
          variant: 'ghost',
          focusKey: 'recipe-cut',
          disabled: !hasPieces || !canCutBoard(sizes),
          onClick: () => this.cutCurrentPortion(),
        }),
        Button(addLabel, {
          variant: 'primary',
          focusKey: 'recipe-add',
          disabled: !hasPieces,
          onClick: () => this.addPieceToPot(0),
        }),
        Button('↩️ Quitar', {
          variant: 'ghost',
          focusKey: 'recipe-undo',
          disabled: this.history.length === 0,
          onClick: () => this.undoLastAddition(),
        }),
        Button('🫧 Vaciar', {
          variant: 'ghost',
          focusKey: 'recipe-empty',
          disabled: this.history.length === 0,
          onClick: () => this.emptyPot(),
        }),
        ...KITCHEN_VERBS.map((v) =>
          Button(`${v.emoji} ${v.label.es}`, {
            variant: 'secondary',
            focusKey: `recipe-verb-${v.id}`,
            onClick: () => this.finishWithVerb(v.id),
          }),
        ),
      ],
      onExit: () => ctx.exitStation(),
    });
  }

  private raycastStation(raycaster: THREE.Raycaster):
    | { kind: 'pantry'; ingId: string }
    | { kind: 'knife' }
    | { kind: 'piece'; pieceIndex: number }
    | { kind: 'board' }
    | { kind: 'pot' }
    | null {
    const targets: THREE.Object3D[] = [
      ...Array.from(this.pantryPlates.values(), (p) => p.group),
      this.boardGroup,
      this.potGroup,
    ];
    const hits = raycaster.intersectObjects(targets, true);
    for (const hit of hits) {
      const obj = hit.object;
      const ingId = pickUserData<string>(obj, 'ingId');
      if (ingId) return { kind: 'pantry', ingId };
      const pieceIndex = pickUserData<number>(obj, 'boardPieceIndex');
      if (pieceIndex !== undefined) return { kind: 'piece', pieceIndex };
      const part = pickUserData<string>(obj, 'stationPart');
      if (part === 'knife') {
        // Ignore knife hits while the knife is mid-chop across the board so quick follow-up taps hit pieces
        if (this.knifeChopTimer > 0.08) continue;
        return { kind: 'knife' };
      }
      if (part === 'board') return { kind: 'board' };
      if (part === 'pot') return { kind: 'pot' };
    }
    return null;
  }

  private rayToCounterLocal(raycaster: THREE.Raycaster): THREE.Vector3 | null {
    this.dragPlane.set(UP_AXIS, -(this.position.y + COUNTER_TOP_Y + 0.55));
    if (!raycaster.ray.intersectPlane(this.dragPlane, this.tmpWorldHit)) return null;
    return this.group.worldToLocal(this.tmpWorldHit.clone());
  }

  onPointerDrag(raycaster: THREE.Raycaster, phase: 'start' | 'move' | 'end' | 'cancel'): boolean {
    if (phase === 'cancel') {
      const wasDragging = this.dragPieceIdx !== null;
      this.cancelDrag();
      return wasDragging;
    }
    if (!this.active || this.done) return false;
    if (phase === 'start') {
      const hit = this.raycastStation(raycaster);
      if (!hit || hit.kind !== 'piece') return false;
      this.cancelDrag();
      const local = this.rayToCounterLocal(raycaster);
      this.dragPieceIdx = hit.pieceIndex;
      this.dragMoved = false;
      if (local) {
        this.dragStartLocal.copy(local);
        this.dragCurrentLocal.copy(local);
      }
      return true;
    }

    if (this.dragPieceIdx === null) return false;

    if (phase === 'move') {
      const local = this.rayToCounterLocal(raycaster);
      if (!local) return true;
      this.dragCurrentLocal.copy(local);
      if (!this.dragMoved && local.distanceTo(this.dragStartLocal) > 0.42) {
        this.dragMoved = true;
        const ing = this.getSelectedIngredient();
        const piece = this.boardPieces[this.dragPieceIdx];
        if (ing && piece) {
          clearGroup(this.dragGroup);
          const lay = this.getPieceLayout(piece);
          const palette = INGREDIENT_PALETTES[ing.id] ?? DEFAULT_PALETTE;
          const ghost = makeSolidWedge(0.46, 0.28, lay.thetaStart, lay.thetaLength, palette, true);
          this.dragGroup.add(ghost);
          if (this.pieceMeshes[this.dragPieceIdx]) {
            this.pieceMeshes[this.dragPieceIdx].visible = false;
          }
        }
      }
      if (this.dragMoved && this.dragGroup.children[0]) {
        this.dragGroup.children[0].position.set(
          Math.max(-2.2, Math.min(4.6, local.x)),
          COUNTER_TOP_Y + 0.85,
          Math.max(-1.2, Math.min(1.8, local.z)),
        );
      }
      return true;
    }

    // phase === 'end'
    const idx = this.dragPieceIdx;
    const moved = this.dragMoved;
    const release = this.rayToCounterLocal(raycaster) ?? this.dragCurrentLocal;
    this.cancelDrag();
    if (!moved) {
      // Crisp tap on a piece on the cutting board tosses it right into the pot!
      this.addPieceToPot(idx);
    } else if (release.x > 2.1 && release.z >= -1.6 && release.z <= 2.2) {
      // Dragged past the cutting board toward the pot (clamped cleanly to counter bounds)
      const start = new THREE.Vector3(
        Math.max(-2.2, Math.min(4.6, release.x)),
        COUNTER_TOP_Y + 0.85,
        Math.max(-1.2, Math.min(1.8, release.z)),
      );
      this.addPieceToPot(idx, start);
    }
    return true;
  }

  onPointerMove(raycaster: THREE.Raycaster): string | null {
    if (!this.active || this.done) return null;
    const hit = this.raycastStation(raycaster);
    if (!hit) return null;
    if (hit.kind === 'pantry') {
      const ing = this.recipe.pantry.find((i) => i.id === hit.ingId);
      return ing ? `${ing.emoji} ${ing.name.es} (tocar para poner en la tabla)` : null;
    }
    const sel = this.getSelectedIngredient();
    if (hit.kind === 'knife') {
      if (!sel || this.boardPieces.length === 0) return '🔪 Cuchillo';
      const sz = this.boardPieces[0].size;
      if (sz === 4) return `🔪 Cortar ${sel.emoji} en dos mitades (½)`;
      if (sz === 2) return `🔪 Cortar ${sel.emoji} en cuartos (¼)`;
      return `🔪 ${sel.emoji} ya está en ¼`;
    }
    if (hit.kind === 'piece' && sel && this.boardPieces.length > 0) {
      const piece = this.boardPieces[hit.pieceIndex] ?? this.boardPieces[0];
      return `🥣 Toca o arrastra ${quartersBadge(piece.size)} ${sel.emoji} a la olla`;
    }
    if (hit.kind === 'board') {
      if (!sel || this.boardPieces.length === 0) return '🪵 Tabla de cortar';
      return canCutBoard(this.boardSizes())
        ? `🔪 Cortar ${sel.emoji} (toca la tabla o el cuchillo)`
        : `🥣 Toca los trozos de ${sel.emoji} para echarlos a la olla`;
    }
    return sel && this.boardPieces.length > 0
      ? `🥣 Echar ${quartersBadge(this.boardPieces[0].size)} ${sel.emoji} a la olla`
      : '🍲 Olla';
  }

  onPointerClick(raycaster: THREE.Raycaster): boolean {
    if (!this.active || this.done) return false;
    const hit = this.raycastStation(raycaster);
    if (!hit) return false;
    if (hit.kind === 'pantry') {
      this.selectIngredient(hit.ingId);
      return true;
    }
    if (hit.kind === 'knife') {
      this.cutCurrentPortion();
      return true;
    }
    if (hit.kind === 'piece') {
      this.addPieceToPot(hit.pieceIndex);
      return true;
    }
    if (hit.kind === 'board') {
      if (!this.hasBoardPieces()) {
        playSfx('step');
        this.message = 'Primero toca un ingrediente de los platos de la mesa.';
        this.renderHud();
        return true;
      }
      if (canCutBoard(this.boardSizes())) {
        this.cutCurrentPortion();
      } else {
        this.addPieceToPot(0);
      }
      return true;
    }
    if (hit.kind === 'pot') {
      this.addPieceToPot(0);
      return true;
    }
    return false;
  }

  onKeyDown(e: KeyboardEvent): boolean {
    if (!this.active || this.done) return false;
    const target = e.target instanceof Element ? e.target : null;
    if (e.key >= '1' && e.key <= '6') {
      const idx = Number(e.key) - 1;
      const ing = this.recipe.pantry[idx];
      if (ing) {
        this.selectIngredient(ing.id);
        return true;
      }
    }
    if (target?.closest('button, a, [role="button"]')) return false;
    if (e.key === 'c' || e.key === 'C' || e.key === 'k' || e.key === 'K') {
      this.cutCurrentPortion();
      return true;
    }
    if (e.key === 'Backspace') {
      this.undoLastAddition();
      return true;
    }
    return false;
  }

  update(dt: number): void {
    this.animTimeRef.v += dt;
    const t = this.animTimeRef.v;

    // Grounded pantry plates — only selection ring glows and emoji bobs softly.
    this.pantryPlates.forEach((entry, id) => {
      const selected = id === this.selectedIngId && this.boardPieces.length > 0;
      entry.ring.visible = selected;
      entry.icon.position.y = selected ? 0.78 + Math.sin(t * 5) * 0.05 : 0.68;
    });

    // Playful knife chop animation
    if (this.knifeChopTimer > 0) {
      this.knifeChopTimer = Math.max(0, this.knifeChopTimer - dt);
      const p = 1 - this.knifeChopTimer / 0.26;
      const swing = Math.sin(p * Math.PI);
      this.knifePivot.rotation.x = -0.32 + swing * 0.62;
      this.knifePivot.position.y = BOARD_SLAB_H + 0.42 - swing * 0.08;
      this.knifePivot.position.x = 0.95 - swing * 1.15;
    } else {
      this.knifePivot.rotation.x += (-0.32 - this.knifePivot.rotation.x) * (1 - Math.exp(-10 * dt));
      this.knifePivot.position.y += (BOARD_SLAB_H + 0.42 - this.knifePivot.position.y) * (1 - Math.exp(-10 * dt));
      this.knifePivot.position.x += (0.95 - this.knifePivot.position.x) * (1 - Math.exp(-10 * dt));
    }

    // Pop bounce on cutting board portion
    if (this.portionPopTimer > 0) {
      this.portionPopTimer = Math.max(0, this.portionPopTimer - dt);
      const s = 1 + Math.sin((this.portionPopTimer / 0.24) * Math.PI) * 0.16;
      this.portionGroup.scale.set(s, 2 - s, s);
    } else {
      this.portionGroup.scale.set(1, 1, 1);
    }

    // Soup level smoothly rises with total quarters inside the pot
    const totalQuarters = Object.values(this.pot).reduce((sum, q) => sum + Math.max(0, q), 0);
    const targetQuarters = Math.max(4, this.recipe.requirements.reduce((sum, r) => sum + r.targetQuarters, 0));
    const fillRatio = Math.min(1, totalQuarters / targetQuarters);
    const targetLiquidY = 0.48 + fillRatio * 0.84;
    this.potLiquid.position.y += (targetLiquidY - this.potLiquid.position.y) * (1 - Math.exp(-7 * dt));
    this.potBitsGroup.position.y = this.potLiquid.position.y + 0.08;
    this.potBitsGroup.children.forEach((child) => {
      const phase = (child.userData.phase as number) ?? 0;
      child.position.y = 0.05 + Math.sin(t * 2.8 + phase) * 0.03;
    });

    // Pot squash & stretch wobble
    if (this.potBounceTimer > 0) {
      this.potBounceTimer = Math.max(0, this.potBounceTimer - dt);
      const b = Math.sin((this.potBounceTimer / 0.35) * Math.PI * 2) * 0.08;
      this.potGroup.scale.set(1 + b, 1 - b, 1 + b);
    } else {
      this.potGroup.scale.set(1, 1, 1);
    }

    // Flying tossed slice arcs from cutting board into pot
    for (let i = this.flyingSlices.length - 1; i >= 0; i -= 1) {
      const fs = this.flyingSlices[i];
      fs.elapsed += dt;
      const u = Math.min(1, fs.elapsed / fs.duration);
      fs.mesh.position.lerpVectors(fs.start, fs.end, u);
      fs.mesh.position.y += Math.sin(u * Math.PI) * 1.45;
      fs.mesh.rotation.y += dt * 7;
      fs.mesh.rotation.x += dt * 4;
      if (u >= 1) {
        this.flyingGroup.remove(fs.mesh);
        disposeObjectTree(fs.mesh);
        this.flyingSlices.splice(i, 1);
      }
    }
  }
}
