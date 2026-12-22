import * as THREE from 'three';
import {
  checkRecipe,
  CHEFS,
  dishComplimentEs,
  DISHES,
  generateRecipe,
  jugReadoutEs,
  quartersBadge,
  recipeSpeech,
  RECIPES_PER_ROUND,
  SCOOPS,
  VERBS,
  type Dish,
  type Recipe,
  type VerbId,
} from '../../games/recipe/logic';
import { diagnoseRecipeMistake } from '../../shared/coach';
import { mulberry32, pick, shuffle } from '../../shared/rng';
import { playSfx } from '../../shared/sfx';
import { speakEnglish } from '../../shared/voice';
import { Button } from '../../ui/components';
import { h } from '../../ui/dom';
import { LANDMARK_PADS, type CollisionWorld } from '../engine/terrain';
import { addInkOutline, createCanvasBadgeTexture, createSignSprite, toonMat } from '../engine/toonMaterials';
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

export class RecipeStation3D implements WorldGameStation {
  readonly id = 'recipe' as const;
  readonly title = 'Cocina del Bosque';
  readonly emoji = '🍳';
  readonly position: THREE.Vector3;
  readonly interactRadius = 7.5;
  readonly cameraPos: THREE.Vector3;
  readonly cameraLookAt: THREE.Vector3;
  readonly group = new THREE.Group();

  private readonly rng = mulberry32(makeStationSeed(0x2113));
  private ctx: StationContext | null = null;
  private active = false;
  private index = 0;
  private roundDishes: Dish[] = [];
  private recipe: Recipe = generateRecipe(this.rng, 0);
  private chef: (typeof CHEFS)[number] = CHEFS[0];
  private chosenIds = new Set<string>();
  private quarters = 0;
  private done = false;
  private earned: string[] = [];
  private message: string | null = null;
  private mistakes = 0;

  private readonly pantryGroup = new THREE.Group();
  private readonly pantryMeshes = new Map<string, THREE.Group>();
  private readonly jugLiquid: THREE.Mesh;
  private readonly jugLiquidMat = toonMat(0xd7ebff, { transparent: true, opacity: 0.92 });
  private readonly animTimeRef = { v: 0 };

  constructor(collisions: CollisionWorld) {
    const pad = LANDMARK_PADS.recipe;
    this.position = new THREE.Vector3(pad.x, pad.height, pad.z);
    this.group.position.copy(this.position);
    this.cameraPos = new THREE.Vector3(pad.x, pad.height + 5.6, pad.z + 11.0);
    this.cameraLookAt = new THREE.Vector3(pad.x, pad.height + 1.8, pad.z - 0.3);

    // Outdoor kitchen counter
    const counter = new THREE.Mesh(new THREE.BoxGeometry(8.6, 1.3, 2.5), toonMat(0xfffaf0));
    counter.position.set(0, 0.65, -0.5);
    counter.castShadow = true;
    counter.receiveShadow = true;
    addInkOutline(counter, 1.02);
    this.group.add(counter);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.35, 4.4), toonMat(0xff9e7d));
    roof.position.set(0, 4.4, -0.6);
    roof.castShadow = true;
    this.group.add(roof);
    for (const sx of [-4.1, 4.1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 4.4, 6), toonMat(0x8d5b34));
      post.position.set(sx, 2.2, -1.6);
      this.group.add(post);
    }

    const banner = createSignSprite('🍳 Cocina del Bosque', {
      bg: '#ffd6c9',
      fg: '#1f1b3d',
      width: 340,
      height: 80,
      fontSize: 34,
      worldWidth: 4.5,
    });
    banner.position.set(0, 5.2, -0.5);
    this.group.add(banner);

    // Translucent glass measuring jug on right side of counter
    const jugGlass = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.65, 2.2, 14),
      toonMat(0xe6fbff, { transparent: true, opacity: 0.36 }),
    );
    jugGlass.position.set(2.8, 2.4, -0.4);
    this.group.add(jugGlass);

    this.jugLiquid = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.6, 1.0, 14), this.jugLiquidMat);
    this.jugLiquid.position.set(2.8, 1.35, -0.4);
    this.jugLiquid.scale.y = 0.01;
    this.group.add(this.jugLiquid);

    // Graduated fraction rings (½, 1, 1½, 2)
    for (const frac of [0.25, 0.5, 0.75, 1]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.76 - (1 - frac) * 0.08, 0.02, 4, 16), toonMat(0x1f1b3d));
      ring.rotation.x = Math.PI / 2;
      ring.position.set(2.8, 1.35 + frac * 2.0, -0.4);
      this.group.add(ring);
    }

    // Prep bowl on left
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.62, 0.65, 12), toonMat(0x5b3df5));
    bowl.position.set(-2.7, 1.62, -0.4);
    addInkOutline(bowl, 1.04);
    this.group.add(bowl);

    // Dynamic pantry ingredients group
    this.pantryGroup.position.set(-0.2, 1.32, 1.6);
    this.group.add(this.pantryGroup);

    collisions.addCircle(pad.x, pad.z - 0.5, 3.2);
  }

  enter(ctx: StationContext): void {
    this.ctx = ctx;
    this.active = true;
    this.index = 0;
    this.done = false;
    this.earned = [];
    this.roundDishes = shuffle(this.rng, DISHES).slice(0, RECIPES_PER_ROUND);
    this.startRecipe();
  }

  exit(): void {
    this.active = false;
    this.ctx = null;
  }

  private startRecipe(): void {
    this.recipe = generateRecipe(this.rng, this.index, this.roundDishes[this.index]);
    this.chef = pick(this.rng, CHEFS);
    this.chosenIds.clear();
    this.quarters = 0;
    this.mistakes = 0;
    this.message = null;
    this.jugLiquidMat.color.set(this.recipe.liquid.color);
    this.rebuildPantry();
    speakEnglish(recipeSpeech(this.recipe, 'en', this.index), { mode: 'event', role: 'event' });
    this.renderHud();
  }

  private rebuildPantry(): void {
    clearGroup(this.pantryGroup);
    this.pantryMeshes.clear();

    this.recipe.pantry.forEach((ing, idx) => {
      const g = new THREE.Group();
      const row = idx < 3 ? 0 : 1;
      const col = idx % 3;
      g.position.set((col - 1) * 1.95, 0, row * 1.35);

      const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.58, 0.14, 12), toonMat(0xfffaf0));
      plate.castShadow = true;
      const icon = new THREE.Sprite(new THREE.SpriteMaterial({
        map: createCanvasBadgeTexture(`${ing.emoji}`, { bg: '#ffffff', width: 120, height: 120, shape: 'circle', fontSize: 66 }),
        transparent: true,
      }));
      icon.scale.set(0.95, 0.95, 1);
      icon.position.y = 0.65;
      g.add(plate, icon);
      g.userData.ingId = ing.id;
      this.pantryMeshes.set(ing.id, g);
      this.pantryGroup.add(g);
    });
  }

  private toggleIngredient(id: string): void {
    if (this.chosenIds.has(id)) {
      this.chosenIds.delete(id);
      playSfx('remove');
    } else {
      this.chosenIds.add(id);
      playSfx('pop');
      const ing = this.recipe.pantry.find((i) => i.id === id);
      if (ing) speakEnglish(ing.name.en, { mode: 'click' });
    }
    this.message = null;
    this.renderHud();
  }

  private pour(q: number): void {
    this.quarters = Math.min(this.recipe.maxQuarters + 2, this.quarters + q);
    playSfx('splash');
    speakEnglish(quartersBadge(q), { mode: 'click' });
    this.message = null;
    this.renderHud();
  }

  private finishWithVerb(verbId: VerbId): void {
    if (this.done || !this.ctx) return;
    const res = checkRecipe(this.recipe, [...this.chosenIds], this.quarters, verbId, this.rng);
    if (res.ok) {
      playSfx('levelUp');
      const emoji = this.recipe.dish.emoji;
      this.earned.push(emoji);
      awardStationReward(this.ctx, (p) => {
        p.recipe.cooked += 1;
        if (!p.recipe.dishes.includes(emoji)) p.recipe.dishes.push(emoji);
      });
      this.index += 1;
      if (this.index >= RECIPES_PER_ROUND) {
        this.done = true;
        finishStationRound(this.ctx);
      } else {
        const comp = dishComplimentEs(this.recipe.dish);
        this.startRecipe();
        this.message = `🎉 ¡Qué ${comp}! Siguiente receta.`;
      }
    } else {
      this.mistakes += 1;
      playSfx('oops');
      const advice = diagnoseRecipeMistake(this.recipe, [...this.chosenIds], this.quarters, verbId);
      this.message = res.reason.es;
      speakEnglish(this.mistakes >= 2 ? advice.hint : res.reason.en, { mode: 'event', role: 'event' });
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
        index: RECIPES_PER_ROUND,
        total: RECIPES_PER_ROUND,
        onExit: () => ctx.exitStation(),
        endCard: {
          title: '👨‍🍳 ¡Gran chef del bosque!',
          art: h('p', { class: 'big-emoji' }, this.earned.join(' ')),
          body: `Cocinaste ${RECIPES_PER_ROUND} platos riquísimos.`,
          againLabel: 'Cocinar más',
          againVoice: 'Cook again',
          onAgain: () => {
            this.index = 0;
            this.done = false;
            this.earned = [];
            this.roundDishes = shuffle(this.rng, DISHES).slice(0, RECIPES_PER_ROUND);
            this.startRecipe();
          },
          onBreakChange: () => this.renderHud(),
        },
      });
      return;
    }

    const pickedEmojis = [...this.chosenIds]
      .map((id) => this.recipe.pantry.find((i) => i.id === id)?.emoji ?? '')
      .join(' ');

    renderStationHud(ctx.hudRoot, {
      title: '🍳 Cocina del Bosque',
      noun: 'Receta',
      index: this.index,
      total: RECIPES_PER_ROUND,
      bubble: {
        emoji: this.chef.emoji,
        name: this.chef.name.es,
        englishName: this.chef.name.en,
        text: recipeSpeech(this.recipe, 'es', this.index),
        englishText: recipeSpeech(this.recipe, 'en', this.index),
        extra: h('p', { class: 'st-hud__chip' }, `${jugReadoutEs(this.quarters, this.recipe.liquid)} · ${pickedEmojis || 'Elige ingredientes 3D'}`),
      },
      message: this.message,
      actions: [
        ...SCOOPS.map((q) => Button(`+${quartersBadge(q)} taza`, { variant: 'ghost', onClick: () => this.pour(q) })),
        Button('🫧 Vaciar jarra', { variant: 'ghost', onClick: () => { this.quarters = 0; playSfx('remove'); this.renderHud(); } }),
        ...VERBS.map((v) => Button(`${v.emoji} ${v.label.es}`, { variant: 'secondary', onClick: () => this.finishWithVerb(v.id) })),
      ],
      onExit: () => ctx.exitStation(),
    });
  }

  onPointerMove(raycaster: THREE.Raycaster): string | null {
    const hits = raycaster.intersectObjects([...this.pantryMeshes.values()], true);
    if (hits.length === 0) return null;
    const ingId = pickUserData<string>(hits[0].object, 'ingId');
    const ing = this.recipe.pantry.find((i) => i.id === ingId);
    return ing ? `${ing.emoji} ${ing.name.es}` : null;
  }

  onPointerClick(raycaster: THREE.Raycaster): boolean {
    const hits = raycaster.intersectObjects([...this.pantryMeshes.values()], true);
    if (hits.length === 0) return false;
    const ingId = pickUserData<string>(hits[0].object, 'ingId');
    if (!ingId) return false;
    this.toggleIngredient(ingId);
    return true;
  }

  update(dt: number): void {
    this.animTimeRef.v += dt;
    const targetFill = Math.max(0.01, Math.min(2.0, (this.quarters / 8) * 2.0));
    this.jugLiquid.scale.y += (targetFill - this.jugLiquid.scale.y) * (1 - Math.exp(-9 * dt));
    this.jugLiquid.position.y = 1.32 + this.jugLiquid.scale.y * 0.5;

    this.pantryMeshes.forEach((g, id) => {
      const selected = this.chosenIds.has(id);
      g.position.y = selected ? 0.35 + Math.sin(this.animTimeRef.v * 5) * 0.05 : 0;
    });
  }
}
