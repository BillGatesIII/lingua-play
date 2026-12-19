import { describe, expect, it } from 'vitest';
import { diagnoseRecipeMistake } from '../../shared/coach';
import { mulberry32 } from '../../shared/rng';
import {
  CHEFS, DISHES, INGREDIENTS, LIQUIDS, PANTRY_SIZE, VERBS, checkRecipe, dishComplimentEs,
  generateRecipe, jugReadoutEs, quartersBadge, quartersOfLiquid, quartersText, recipeSpeech,
} from './logic';

describe('recipe logic', () => {
  it('generates realistic recipes with dish-appropriate liquids, ingredients, pantry, and verbs', () => {
    const rng = mulberry32(9);
    for (let i = 0; i < 5; i++) {
      for (let n = 0; n < 30; n++) {
        const r = generateRecipe(rng, i);
        expect(r.targetQuarters).toBe(r.baseQuarters * r.scale);
        expect(r.targetQuarters).toBeGreaterThan(0);
        expect(r.targetQuarters).toBeLessThanOrEqual(r.maxQuarters);
        expect(r.ingredients.length).toBe(i < 2 ? 2 : 3);
        expect(r.pantry.length).toBe(PANTRY_SIZE);
        for (const ing of r.ingredients) {
          expect(r.dish.ingredientIds).toContain(ing.id);
          expect(r.pantry.some((p) => p.id === ing.id)).toBe(true);
        }
        expect(r.dish.verbs).toContain(r.verb.id);
        expect(r.liquid).toEqual(LIQUIDS[r.dish.liquid]);
      }
    }

    // Specific realism checks: pizza uses tomato sauce + bake (never cold); ice cream uses cream + chill (never carrot); salad dressing capped <= 1 cup
    const pizza = DISHES.find((d) => d.emoji === '🍕')!;
    const iceCream = DISHES.find((d) => d.emoji === '🍨')!;
    const salad = DISHES.find((d) => d.emoji === '🥗')!;
    for (let n = 0; n < 20; n++) {
      const rp = generateRecipe(rng, n % 5, pizza);
      expect(rp.liquid.id).toBe('tomato-sauce');
      expect(rp.verb.id).toBe('bake');
      expect(rp.ingredients.length).toBeGreaterThanOrEqual(2);

      const ri = generateRecipe(rng, n % 5, iceCream);
      expect(ri.liquid.id).toBe('cream');
      expect(ri.verb.id).toBe('chill');
      expect(ri.ingredients.some((ing) => ing.id === 'carrot')).toBe(false);
      expect(ri.ingredients.length).toBeGreaterThanOrEqual(2);

      const rs = generateRecipe(rng, n % 5, salad);
      expect(rs.liquid.id).toBe('dressing');
      expect(rs.targetQuarters).toBeLessThanOrEqual(4);
    }
  });

  it('formats fractions, liquids, and bilingual recipe speeches across all dishes and chefs', () => {
    expect(quartersBadge(0)).toBe('0');
    expect(quartersBadge(1)).toBe('¼');
    expect(quartersBadge(2)).toBe('½');
    expect(quartersBadge(3)).toBe('¾');
    expect(quartersBadge(4)).toBe('1');
    expect(quartersBadge(6)).toBe('1 ½');
    expect(quartersText(2, 'es')).toBe('media taza');
    expect(quartersText(3, 'en')).toBe('three quarters of a cup');
    expect(quartersText(5, 'es')).toBe('una taza y cuarto');
    expect(quartersText(6, 'es')).toBe('una taza y media');
    expect(quartersText(7, 'es')).toBe('una taza y tres cuartos');
    expect(quartersText(5, 'en')).toBe('one and a quarter cups');
    expect(quartersText(6, 'en')).toBe('one and a half cups');
    expect(quartersText(7, 'en')).toBe('one and three-quarter cups');
    expect(quartersOfLiquid(2, LIQUIDS['tomato-sauce'], 'es')).toBe('media taza de salsa de tomate');
    expect(quartersOfLiquid(2, LIQUIDS['tomato-sauce'], 'en')).toBe('half a cup of tomato sauce');
    expect(quartersOfLiquid(6, LIQUIDS.milk, 'es')).toBe('una taza y media de leche');
    expect(quartersOfLiquid(6, LIQUIDS.milk, 'en')).toBe('one and a half cups of milk');
    expect(jugReadoutEs(0, LIQUIDS.milk)).toBe('🥛 0 tazas de leche');
    expect(jugReadoutEs(2, LIQUIDS['tomato-sauce'])).toBe('🍅 ½ taza de salsa de tomate');
    expect(jugReadoutEs(4, LIQUIDS.milk)).toBe('🥛 1 taza de leche');
    expect(jugReadoutEs(5, LIQUIDS.milk)).toBe('🥛 1 ¼ tazas de leche');
    expect(jugReadoutEs(8, LIQUIDS.milk)).toBe('🥛 2 tazas de leche');

    expect(CHEFS.length).toBeGreaterThanOrEqual(10);
    expect(DISHES.length).toBeGreaterThanOrEqual(12);
    expect(dishComplimentEs(DISHES.find((d) => d.emoji === '🍲')!)).toBe('deliciosa');
    expect(dishComplimentEs(DISHES.find((d) => d.emoji === '🍛')!)).toBe('delicioso');
    expect(dishComplimentEs(DISHES.find((d) => d.emoji === '🥞')!)).toBe('deliciosas');
    expect(dishComplimentEs(DISHES.find((d) => d.emoji === '🍜')!)).toBe('deliciosos');

    for (const dish of DISHES) {
      const liquid = LIQUIDS[dish.liquid];
      const ings = dish.ingredientIds.slice(0, 2).map((id) => INGREDIENTS.find((x) => x.id === id)!);
      const verb = VERBS.find((v) => v.id === dish.verbs[0])!;
      for (const scale of [1, 2] as const) {
        const r = {
          dish,
          liquid,
          ingredients: ings,
          pantry: INGREDIENTS.slice(0, PANTRY_SIZE),
          baseQuarters: 2,
          scale,
          targetQuarters: 2 * scale,
          maxQuarters: 8,
          verb,
        };
        for (const variant of [-1, 0, 1, 2]) {
          const es = recipeSpeech(r, 'es', variant);
          const en = recipeSpeech(r, 'en', variant);
          expect(es).toContain(dish.name.es);
          expect(es).toContain(liquid.name.es);
          expect(en).toContain(dish.name.en);
          expect(en).toContain(liquid.name.en);
          expect(en).not.toContain('Cook ');
          if (dish.plural) expect(es).not.toContain('Me apetece ');
        }
      }
    }
  });

  it('validates ingredients, fraction amount, and final action verb', () => {
    const r = generateRecipe(mulberry32(5), 0);
    const ids = r.ingredients.map((i) => i.id);
    const wrongVerb = VERBS.find((v) => v.id !== r.verb.id)!.id;

    expect(checkRecipe(r, [], r.targetQuarters, r.verb.id).ok).toBe(false);
    expect(checkRecipe(r, ids, r.targetQuarters - 1, r.verb.id).ok).toBe(false);
    expect(checkRecipe(r, ids, r.targetQuarters + 1, r.verb.id).ok).toBe(false);
    expect(checkRecipe(r, ids, r.targetQuarters, wrongVerb).ok).toBe(false);
    expect(checkRecipe(r, ids, r.targetQuarters, r.verb.id)).toEqual({ ok: true });

    // Plural vs singular grammar for extra ingredients across rng variants
    const lemon = INGREDIENTS.find((i) => i.id === 'lemon')!;
    const lemonOnly = { ...r, ingredients: [lemon] };
    const seenStrawberry = new Set<string>();
    for (let seed = 0; seed < 15; seed++) {
      const res = checkRecipe(lemonOnly, ['strawberry'], lemonOnly.targetQuarters, lemonOnly.verb.id, mulberry32(seed));
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.reason.es).not.toContain('fresas no aparece ');
        expect(res.reason.en).not.toContain('strawberries is not');
        seenStrawberry.add(res.reason.en);
      }
    }
    expect(seenStrawberry.size).toBe(2);
    expect([...seenStrawberry].some((line) => line.includes('Strawberries are not'))).toBe(true);

    // Plural dishes use "them" in English instructions and coach hints
    const pluralDish = DISHES.find((d) => d.plural)!;
    const pluralRecipe = generateRecipe(mulberry32(7), 0, pluralDish);
    expect(recipeSpeech(pluralRecipe, 'en')).toContain(`${pluralRecipe.verb.label.en.toLowerCase()} them`);
    const otherVerb = VERBS.find((v) => v.id !== pluralRecipe.verb.id)!.id;
    const hint = diagnoseRecipeMistake(
      pluralRecipe,
      pluralRecipe.ingredients.map((i) => i.id),
      pluralRecipe.targetQuarters,
      otherVerb,
    ).hint;
    expect(hint).toContain(`${pluralRecipe.verb.label.en.toLowerCase()} them!`);
  });
});
