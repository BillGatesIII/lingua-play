import { describe, expect, it } from 'vitest';
import { DISHES, INGREDIENTS } from '../../games/recipe/logic';
import { mulberry32 } from '../../shared/rng';
import {
  canCutBoard,
  checkKitchenPot,
  cutBoardPieces,
  cutPortion,
  formatBoardBadgeEs,
  formatPotSummaryEs,
  generateKitchenRecipe,
  KITCHEN_PANTRY_SIZE,
  KITCHEN_RECIPES_PER_ROUND,
  kitchenRecipeSpeech,
  ingredientAmountText,
  portionSpokenEn,
  type BoardPortion,
} from './recipe3dLogic';

const byId = (id: string) => {
  const found = INGREDIENTS.find((i) => i.id === id);
  if (!found) throw new Error(`Missing ingredient: ${id}`);
  return found;
};

describe('cutPortion & cutting board pieces', () => {
  it('cuts whole → half → quarter and clamps at quarter', () => {
    expect(cutPortion(4)).toBe(2);
    expect(cutPortion(2)).toBe(1);
    expect(cutPortion(1)).toBe(1);
  });

  it('splits real board pieces and keeps remaining pieces for 3/4 via quarters or half + quarter', () => {
    expect(canCutBoard([])).toBe(false);
    expect(canCutBoard([4])).toBe(true);
    expect(cutBoardPieces([4])).toEqual([2, 2]);
    expect(cutBoardPieces([2, 2])).toEqual([1, 1, 1, 1]);
    expect(cutBoardPieces([1, 1, 1, 1])).toBeNull();

    // Path A: cut whole → 4 quarters, toss 3 into pot → 3/4 in pot, 1 quarter left on board
    let board: BoardPortion[] = [4];
    board = cutBoardPieces(board)!;
    board = cutBoardPieces(board)!;
    expect(formatBoardBadgeEs(board, '🍅')).toBe('4 × ¼ 🍅');
    let pot = 0;
    for (let i = 0; i < 3; i++) pot += board.shift()!;
    expect(pot).toBe(3);
    expect(board).toEqual([1]);
    expect(formatBoardBadgeEs(board, '🍅')).toBe('¼ 🍅');

    // Path B: cut whole → 2 halves, toss 1 half, cut remaining half → 2 quarters, toss 1 quarter → 3/4!
    let board2: BoardPortion[] = cutBoardPieces([4])!;
    let pot2 = board2.shift()!; // 2 (½)
    expect(board2).toEqual([2]);
    board2 = cutBoardPieces(board2)!;
    expect(board2).toEqual([1, 1]);
    pot2 += board2.shift()!; // +1 (¼) = 3 (¾)
    expect(pot2).toBe(3);
    expect(board2).toEqual([1]);

    // Edge cases: empty board, quarter-only board, and mixed sizes
    expect(canCutBoard([1, 1])).toBe(false);
    expect(cutBoardPieces([])).toBeNull();
    expect(formatBoardBadgeEs([], '🍅')).toBe('🍅');
    expect(formatBoardBadgeEs([2, 1, 1], '🍅')).toBe('½ + 2 × ¼ 🍅');
  });

  it('has crisp spoken English labels', () => {
    expect(portionSpokenEn(4)).toBe('one whole');
    expect(portionSpokenEn(2)).toBe('half');
    expect(portionSpokenEn(1)).toBe('a quarter');
  });
});

describe('ingredientAmountText', () => {
  it('formats Spanish concisely for fractions, singles, mixed, and multiples', () => {
    expect(ingredientAmountText(byId('banana'), 1, 'es')).toBe('¼ plátano');
    expect(ingredientAmountText(byId('lemon'), 2, 'es')).toBe('½ limón');
    expect(ingredientAmountText(byId('tomato'), 3, 'es')).toBe('¾ tomate');
    expect(ingredientAmountText(byId('carrot'), 4, 'es')).toBe('1 zanahoria');
    expect(ingredientAmountText(byId('tomato'), 6, 'es')).toBe('1 ½ tomates');
    expect(ingredientAmountText(byId('banana'), 8, 'es')).toBe('2 plátanos');
    expect(ingredientAmountText(byId('strawberry'), 1, 'es')).toBe('¼ fresa');
    expect(ingredientAmountText(byId('strawberry'), 8, 'es')).toBe('2 fresas');
    expect(ingredientAmountText(byId('mushroom'), 2, 'es')).toBe('½ champiñón');
    expect(ingredientAmountText(byId('mushroom'), 8, 'es')).toBe('2 champiñones');
  });

  it('formats English naturally with articles, plurals, and uncountables', () => {
    expect(ingredientAmountText(byId('banana'), 1, 'en')).toBe('a quarter of a banana');
    expect(ingredientAmountText(byId('lemon'), 2, 'en')).toBe('half a lemon');
    expect(ingredientAmountText(byId('tomato'), 3, 'en')).toBe('three quarters of a tomato');
    expect(ingredientAmountText(byId('carrot'), 4, 'en')).toBe('one carrot');
    expect(ingredientAmountText(byId('tomato'), 6, 'en')).toBe('one and a half tomatoes');
    expect(ingredientAmountText(byId('banana'), 8, 'en')).toBe('two bananas');
    expect(ingredientAmountText(byId('egg'), 1, 'en')).toBe('a quarter of an egg');
    expect(ingredientAmountText(byId('egg'), 2, 'en')).toBe('half an egg');
    expect(ingredientAmountText(byId('strawberry'), 6, 'en')).toBe('one and a half strawberries');
    expect(ingredientAmountText(byId('mushroom'), 8, 'en')).toBe('two mushrooms');
    expect(ingredientAmountText(byId('honey'), 1, 'en')).toBe('a quarter spoon of honey');
    expect(ingredientAmountText(byId('honey'), 2, 'en')).toBe('half a spoon of honey');
    expect(ingredientAmountText(byId('honey'), 4, 'en')).toBe('one spoon of honey');
    expect(ingredientAmountText(byId('honey'), 8, 'en')).toBe('two spoons of honey');
    expect(ingredientAmountText(byId('cocoa'), 2, 'en')).toBe('half a spoon of cocoa');
    expect(ingredientAmountText(byId('cocoa'), 8, 'en')).toBe('two spoons of cocoa');
    expect(ingredientAmountText(byId('cheese'), 1, 'en')).toBe('a quarter piece of cheese');
    expect(ingredientAmountText(byId('cheese'), 2, 'en')).toBe('half a piece of cheese');
    expect(ingredientAmountText(byId('cheese'), 4, 'en')).toBe('one piece of cheese');
    expect(ingredientAmountText(byId('cheese'), 8, 'en')).toBe('two pieces of cheese');
    expect(ingredientAmountText(byId('corn'), 4, 'en')).toBe('one cob of corn');
    expect(ingredientAmountText(byId('corn'), 8, 'en')).toBe('two cobs of corn');
  });
});

describe('generateKitchenRecipe', () => {
  it('generates valid recipes across all 5 rounds with pantry size 6 and safe verbs', () => {
    const rng = mulberry32(12345);
    const validTargets = new Set([1, 2, 3, 4, 6, 8]);
    const validVerbs = new Set(['stir', 'bake', 'chill']);

    for (let trial = 0; trial < 20; trial += 1) {
      for (let i = 0; i < KITCHEN_RECIPES_PER_ROUND; i += 1) {
        const dish = DISHES[(trial + i) % DISHES.length];
        const recipe = generateKitchenRecipe(rng, i, dish);

        expect(recipe.pantry).toHaveLength(KITCHEN_PANTRY_SIZE);
        expect(validVerbs.has(recipe.verb.id)).toBe(true);
        expect(recipe.requirements.length).toBeGreaterThanOrEqual(2);
        if (i < 2) {
          expect(recipe.requirements.length).toBe(2);
        } else {
          expect(recipe.requirements.length).toBeLessThanOrEqual(3);
        }

        const pantryIds = new Set(recipe.pantry.map((p) => p.id));
        for (const req of recipe.requirements) {
          expect(pantryIds.has(req.ingredient.id)).toBe(true);
          expect(validTargets.has(req.targetQuarters)).toBe(true);
        }

        if (i === 0) {
          expect(recipe.requirements.some((r) => r.targetQuarters === 2)).toBe(true);
          expect(recipe.requirements.some((r) => r.targetQuarters === 4 || r.targetQuarters === 8)).toBe(true);
        } else {
          expect(recipe.requirements.some((r) => [1, 2, 3, 6].includes(r.targetQuarters))).toBe(true);
        }
      }
    }
  });

  it('never uses slice as the final cooking verb even for salad or taco', () => {
    const rng = mulberry32(77);
    const salad = DISHES.find((d) => d.name.en === 'fresh salad')!;
    const taco = DISHES.find((d) => d.name.en === 'crispy taco')!;
    for (let i = 0; i < 12; i += 1) {
      expect(generateKitchenRecipe(rng, i % 5, salad).verb.id).toBe('stir');
      expect(generateKitchenRecipe(rng, i % 5, taco).verb.id).toBe('stir');
    }
  });
});

describe('kitchenRecipeSpeech', () => {
  it('builds warm, clear ES and EN speech without cup/taza wording', () => {
    const rng = mulberry32(99);
    const smoothie = DISHES.find((d) => d.name.en === 'fruit smoothie')!;
    const recipe = generateKitchenRecipe(rng, 0, smoothie);
    const es = kitchenRecipeSpeech(recipe, 'es', 0);
    const en = kitchenRecipeSpeech(recipe, 'en', 0);

    expect(es).toContain('batido de frutas');
    expect(es.toLowerCase()).not.toContain('taza');
    expect(en).toContain('fruit smoothie');
    expect(en.toLowerCase()).not.toContain('cup');
    expect(es).toContain(recipe.verb.imperative.es);
    expect(en).toContain(recipe.verb.imperative.en);
  });

  it('uses plural agreement for plural dishes like tortitas caseras and fideos con verduras', () => {
    const rng = mulberry32(101);
    const pancakes = DISHES.find((d) => d.name.es === 'tortitas caseras')!;
    const recipe = generateKitchenRecipe(rng, 0, pancakes);
    const es = kitchenRecipeSpeech(recipe, 'es', 1);
    const en = kitchenRecipeSpeech(recipe, 'en', 0);

    expect(es).toContain('¡Hoy tocan unas tortitas caseras!');
    expect(en).toContain(`${recipe.verb.label.en.toLowerCase()} them.`);
  });
});

describe('checkKitchenPot', () => {
  const makeFixedRecipe = () => {
    const smoothie = DISHES.find((d) => d.name.en === 'fruit smoothie')!;
    return {
      dish: smoothie,
      requirements: [
        { ingredient: byId('banana'), targetQuarters: 8 },
        { ingredient: byId('lemon'), targetQuarters: 2 },
      ],
      pantry: [
        byId('banana'),
        byId('lemon'),
        byId('strawberry'),
        byId('cheese'),
        byId('carrot'),
        byId('corn'),
      ],
      verb: { id: 'stir' as const, emoji: '🥄', label: { es: 'Mezclar', en: 'Stir' }, imperative: { es: 'mezcla', en: 'stir it' } },
    };
  };

  it('accepts an exact match with the right verb', () => {
    const recipe = makeFixedRecipe();
    expect(checkKitchenPot(recipe, { banana: 8, lemon: 2 }, 'stir')).toEqual({ ok: true });
  });

  it('flags an extra wrong ingredient', () => {
    const recipe = makeFixedRecipe();
    const res = checkKitchenPot(recipe, { banana: 8, lemon: 2, cheese: 4 }, 'stir');
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason.es).toContain('El queso no va en');
      expect(res.reason.en).toContain('Cheese is not in');
      expect(res.hintEn.toLowerCase()).toContain('cheese');
    }
  });

  it('uses plural grammar for extra plural ingredients (strawberry, mushroom)', () => {
    const recipe = makeFixedRecipe();
    const resStraw = checkKitchenPot(recipe, { banana: 8, lemon: 2, strawberry: 4 }, 'stir');
    expect(resStraw.ok).toBe(false);
    if (!resStraw.ok) {
      expect(resStraw.reason.es).toContain('Las fresas no van en');
      expect(resStraw.reason.en).toContain('Strawberries are not in');
    }

    const resMush = checkKitchenPot(recipe, { banana: 8, lemon: 2, mushroom: 4 }, 'stir');
    expect(resMush.ok).toBe(false);
    if (!resMush.ok) {
      expect(resMush.reason.es).toContain('Los champiñones no van en');
      expect(resMush.reason.en).toContain('Mushrooms are not in');
    }
  });

  it('uses "The" for singular countable extra ingredients in English', () => {
    const recipe = makeFixedRecipe();
    const res = checkKitchenPot(recipe, { banana: 8, lemon: 2, egg: 4 }, 'stir');
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason.es).toContain('El huevo no va en');
      expect(res.reason.en).toContain('The egg is not in');
    }
  });

  it('ignores zero-quantity entries as not in the pot', () => {
    const recipe = makeFixedRecipe();
    expect(checkKitchenPot(recipe, { banana: 8, lemon: 2, cheese: 0 }, 'stir')).toEqual({ ok: true });
  });

  it('flags a missing required ingredient', () => {
    const recipe = makeFixedRecipe();
    const res = checkKitchenPot(recipe, { banana: 8 }, 'stir');
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason.es).toContain('limón');
      expect(res.reason.es).toContain('Falta');
    }
  });

  it('flags too little of an ingredient', () => {
    const recipe = makeFixedRecipe();
    const res = checkKitchenPot(recipe, { banana: 4, lemon: 2 }, 'stir');
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason.es).toContain('Falta plátano');
      expect(res.reason.es).toContain('Pusiste 1');
      expect(res.reason.es).toContain('hacen falta 2');
    }
  });

  it('flags too much of an ingredient', () => {
    const recipe = makeFixedRecipe();
    const res = checkKitchenPot(recipe, { banana: 10, lemon: 2 }, 'stir');
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason.es).toContain('Demasiado plátano');
      expect(res.reason.es).toContain('2 ½');
    }
  });

  it('flags the wrong final cooking verb', () => {
    const recipe = makeFixedRecipe();
    const res = checkKitchenPot(recipe, { banana: 8, lemon: 2 }, 'bake');
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason.es.toLowerCase()).toContain('mezclar');
      expect(res.hintEn).toContain('Stir');
    }
  });
});

describe('formatPotSummaryEs', () => {
  it('shows instructions when empty and concise chips when filled', () => {
    const pantry = [byId('banana'), byId('lemon')];
    expect(formatPotSummaryEs({}, pantry)).toContain('Toca un ingrediente');
    expect(formatPotSummaryEs({ banana: 8, lemon: 2 }, pantry)).toBe('🍲 Olla: 🍌 2 · 🍋 ½');
  });
});
