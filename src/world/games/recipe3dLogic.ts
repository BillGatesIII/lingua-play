import {
  DISHES,
  INGREDIENTS,
  PANTRY_SIZE,
  quartersBadge,
  RECIPES_PER_ROUND,
  VERBS,
  type CookVerb,
  type Dish,
  type Ingredient,
  type VerbId,
} from '../../games/recipe/logic';
import { joinList, numberWord, type Bi, type Lang } from '../../shared/i18n';
import { pick, shuffle, type Rng } from '../../shared/rng';

export type KitchenVerbId = 'stir' | 'bake' | 'chill';
export type BoardPortion = 4 | 2 | 1;

export interface IngredientRequirement {
  ingredient: Ingredient;
  targetQuarters: number;
}

export interface KitchenRecipe {
  dish: Dish;
  requirements: IngredientRequirement[];
  pantry: Ingredient[];
  verb: CookVerb & { id: KitchenVerbId };
}

export const KITCHEN_RECIPES_PER_ROUND = RECIPES_PER_ROUND;
export const KITCHEN_PANTRY_SIZE = PANTRY_SIZE;

const INGREDIENT_BY_ID = new Map(INGREDIENTS.map((ing) => [ing.id, ing]));

export const KITCHEN_VERBS: readonly (CookVerb & { id: KitchenVerbId })[] = VERBS.filter(
  (v): v is CookVerb & { id: KitchenVerbId } => v.id !== 'slice',
);

const KITCHEN_VERB_BY_ID = new Map(KITCHEN_VERBS.map((v) => [v.id, v]));

interface IngredientForms {
  esSg: string;
  esPl: string;
  enSg: string;
  enPl: string;
  uncountableEn?: boolean;
  enUnit?: { sg: string; pl: string };
}

const INGREDIENT_FORMS: Record<string, IngredientForms> = {
  strawberry: { esSg: 'fresa', esPl: 'fresas', enSg: 'strawberry', enPl: 'strawberries' },
  banana: { esSg: 'plátano', esPl: 'plátanos', enSg: 'banana', enPl: 'bananas' },
  lemon: { esSg: 'limón', esPl: 'limones', enSg: 'lemon', enPl: 'lemons' },
  honey: {
    esSg: 'miel',
    esPl: 'miel',
    enSg: 'honey',
    enPl: 'honey',
    uncountableEn: true,
    enUnit: { sg: 'spoon of honey', pl: 'spoons of honey' },
  },
  cocoa: {
    esSg: 'cacao',
    esPl: 'cacao',
    enSg: 'cocoa',
    enPl: 'cocoa',
    uncountableEn: true,
    enUnit: { sg: 'spoon of cocoa', pl: 'spoons of cocoa' },
  },
  egg: { esSg: 'huevo', esPl: 'huevos', enSg: 'egg', enPl: 'eggs' },
  tomato: { esSg: 'tomate', esPl: 'tomates', enSg: 'tomato', enPl: 'tomatoes' },
  cheese: {
    esSg: 'queso',
    esPl: 'quesos',
    enSg: 'cheese',
    enPl: 'cheese',
    uncountableEn: true,
    enUnit: { sg: 'piece of cheese', pl: 'pieces of cheese' },
  },
  carrot: { esSg: 'zanahoria', esPl: 'zanahorias', enSg: 'carrot', enPl: 'carrots' },
  lettuce: { esSg: 'lechuga', esPl: 'lechugas', enSg: 'lettuce', enPl: 'lettuces' },
  corn: {
    esSg: 'maíz',
    esPl: 'maíz',
    enSg: 'corn',
    enPl: 'corn',
    uncountableEn: true,
    enUnit: { sg: 'cob of corn', pl: 'cobs of corn' },
  },
  mushroom: { esSg: 'champiñón', esPl: 'champiñones', enSg: 'mushroom', enPl: 'mushrooms' },
};

function getForms(ing: Ingredient): IngredientForms {
  return INGREDIENT_FORMS[ing.id] ?? {
    esSg: ing.name.es,
    esPl: ing.name.es,
    enSg: ing.name.en,
    enPl: ing.name.en,
  };
}

function enArticle(word: string): 'a' | 'an' {
  return /^[aeiou]/i.test(word) ? 'an' : 'a';
}

const wrapIdx = (index: number, length: number): number =>
  ((Math.trunc(index) % length) + length) % length;

function dishPhrase(dish: Dish, lang: Lang): string {
  if (lang === 'es') {
    const art = dish.plural
      ? (dish.gender === 'f' ? 'unas' : 'unos')
      : (dish.gender === 'f' ? 'una' : 'un');
    return `${art} ${dish.name.es}`;
  }
  if (dish.plural || dish.uncountableEn) return dish.name.en;
  return `${enArticle(dish.name.en)} ${dish.name.en}`;
}

/** Cuts the piece currently on the cutting board in half: 1 (4) → ½ (2) → ¼ (1). */
export function cutPortion(currentQuarters: BoardPortion): 2 | 1 {
  if (currentQuarters === 4) return 2;
  return 1;
}

/** True if at least one piece on the cutting board can still be cut smaller than ¼. */
export function canCutBoard(pieces: readonly BoardPortion[]): boolean {
  return pieces.some((p) => p > 1);
}

/**
 * Slices every cuttable piece currently on the cutting board in half:
 * `[4]` → `[2, 2]`, `[2, 2]` → `[1, 1, 1, 1]`, `[2]` → `[1, 1]`.
 * Returns `null` when the board is empty or already cut down to quarters.
 */
export function cutBoardPieces(pieces: readonly BoardPortion[]): BoardPortion[] | null {
  if (!canCutBoard(pieces)) return null;
  const next: BoardPortion[] = [];
  for (const p of pieces) {
    if (p === 4) next.push(2, 2);
    else if (p === 2) next.push(1, 1);
    else next.push(1);
  }
  return next;
}

/** Compact label for the pieces sitting on the cutting board, e.g. `3 × ¼ 🍅` or `1 🍌`. */
export function formatBoardBadgeEs(pieces: readonly BoardPortion[], emoji: string): string {
  if (pieces.length === 0) return emoji;
  const counts = new Map<BoardPortion, number>();
  for (const size of pieces) {
    counts.set(size, (counts.get(size) ?? 0) + 1);
  }
  const parts = Array.from(counts.entries())
    .sort((a, b) => b[0] - a[0])
    .map(([size, count]) => (count === 1 ? quartersBadge(size) : `${count} × ${quartersBadge(size)}`));
  return `${parts.join(' + ')} ${emoji}`;
}

/** Concise Spanish & natural spoken English phrasing for any ingredient quantity (in quarters). */
export function ingredientAmountText(ing: Ingredient, quarters: number, lang: Lang): string {
  const f = getForms(ing);
  const safeQ = Math.max(0, Math.round(quarters));
  const whole = Math.floor(safeQ / 4);
  const rem = safeQ % 4;

  if (lang === 'es') {
    if (safeQ === 0) return `0 ${f.esPl}`;
    const noun = safeQ <= 4 ? f.esSg : f.esPl;
    return `${quartersBadge(safeQ)} ${noun}`;
  }

  if (safeQ === 0) return `zero ${f.enPl}`;

  if (f.uncountableEn) {
    if (f.enUnit) {
      if (whole === 0) {
        if (rem === 1) return `a quarter ${f.enUnit.sg}`;
        if (rem === 2) return `half a ${f.enUnit.sg}`;
        return `three quarters of a ${f.enUnit.sg}`;
      }
      const wholeWord = numberWord(whole, 'en');
      if (rem === 0) return `${wholeWord} ${whole === 1 ? f.enUnit.sg : f.enUnit.pl}`;
      const remWord = rem === 1 ? 'a quarter' : rem === 2 ? 'a half' : 'three quarters';
      return `${wholeWord} and ${remWord} ${f.enUnit.pl}`;
    }
    if (whole === 0) {
      if (rem === 1) return `a quarter of ${f.enSg}`;
      if (rem === 2) return `half of ${f.enSg}`;
      return `three quarters of ${f.enSg}`;
    }
    const wholeWord = numberWord(whole, 'en');
    if (rem === 0) return `${wholeWord} ${f.enSg}`;
    const remWord = rem === 1 ? 'a quarter' : rem === 2 ? 'a half' : 'three quarters';
    return `${wholeWord} and ${remWord} ${f.enSg}`;
  }

  if (whole === 0) {
    const art = enArticle(f.enSg);
    if (rem === 1) return `a quarter of ${art} ${f.enSg}`;
    if (rem === 2) return `half ${art} ${f.enSg}`;
    return `three quarters of ${art} ${f.enSg}`;
  }

  const wholeWord = numberWord(whole, 'en');
  if (rem === 0) {
    return `${wholeWord} ${whole === 1 ? f.enSg : f.enPl}`;
  }
  const remWord = rem === 1 ? 'a quarter' : rem === 2 ? 'a half' : 'three quarters';
  return `${wholeWord} and ${remWord} ${f.enPl}`;
}

/** Short spoken English cue when slicing a piece on the cutting board. */
export function portionSpokenEn(quarters: BoardPortion): string {
  if (quarters === 4) return 'one whole';
  if (quarters === 2) return 'half';
  return 'a quarter';
}

function mapDishVerb(dish: Dish, rng: Rng): CookVerb & { id: KitchenVerbId } {
  const mapped: KitchenVerbId[] = [];
  for (const v of dish.verbs) {
    const id: KitchenVerbId = v === 'slice' ? 'stir' : v;
    if (!mapped.includes(id)) mapped.push(id);
  }
  const chosenId = mapped.length > 0 ? pick(rng, mapped) : 'stir';
  return KITCHEN_VERB_BY_ID.get(chosenId) ?? KITCHEN_VERBS[0];
}

const FRACTIONAL_TARGETS = [1, 2, 3, 6] as const;
const VARIED_TARGETS = [1, 2, 3, 4, 6, 8] as const;

export function generateKitchenRecipe(
  rng: Rng,
  index: number,
  dishOverride?: Dish,
): KitchenRecipe {
  const dish = dishOverride ?? DISHES[index % DISHES.length];
  const validPool = dish.ingredientIds
    .map((id) => INGREDIENT_BY_ID.get(id))
    .filter((ing): ing is Ingredient => Boolean(ing));

  const reqCount = Math.min(
    validPool.length,
    index < 2 ? 2 : (rng() < 0.55 ? 3 : 2),
  );
  const chosen = shuffle(rng, validPool).slice(0, reqCount);

  let targets: number[];
  if (index === 0 && chosen.length === 2) {
    const wholeOrMulti = rng() < 0.5 ? 4 : 8;
    targets = shuffle(rng, [wholeOrMulti, 2]);
  } else {
    targets = chosen.map(() => pick(rng, VARIED_TARGETS));
    const hasSpecial = targets.some((t) => t !== 4);
    if (!hasSpecial && targets.length > 0) {
      targets[0] = pick(rng, FRACTIONAL_TARGETS);
    }
    const allEqual = targets.length >= 2 && targets.every((t) => t === targets[0]);
    if (allEqual) {
      const alternatives = VARIED_TARGETS.filter((t) => t !== targets[0]);
      targets[targets.length - 1] = pick(rng, alternatives);
    }
    // Keep at least one fractional item in rounds 1..4 so cutting shines alongside counting.
    if (!targets.some((t) => t === 1 || t === 2 || t === 3 || t === 6) && targets.length > 0) {
      const replaceIdx = Math.floor(rng() * targets.length);
      targets[replaceIdx] = pick(rng, FRACTIONAL_TARGETS);
    }
  }

  const requirements: IngredientRequirement[] = chosen.map((ingredient, i) => ({
    ingredient,
    targetQuarters: targets[i] ?? 2,
  }));

  const requiredIds = new Set(chosen.map((i) => i.id));
  const distractors = shuffle(
    rng,
    INGREDIENTS.filter((i) => !requiredIds.has(i.id)),
  ).slice(0, Math.max(0, KITCHEN_PANTRY_SIZE - chosen.length));
  const pantry = shuffle(rng, [...chosen, ...distractors]);

  const verb = mapDishVerb(dish, rng);
  return { dish, requirements, pantry, verb };
}

export function kitchenRecipeSpeech(recipe: KitchenRecipe, lang: Lang, variant = 0): string {
  const dishText = dishPhrase(recipe.dish, lang);
  const reqList = joinList(
    recipe.requirements.map((req) =>
      lang === 'es'
        ? `${ingredientAmountText(req.ingredient, req.targetQuarters, 'es')} ${req.ingredient.emoji}`
        : ingredientAmountText(req.ingredient, req.targetQuarters, 'en'),
    ),
    lang,
  );
  const verbEs = recipe.verb.imperative.es;
  const verbEn = recipe.dish.plural
    ? `${recipe.verb.label.en.toLowerCase()} them`
    : recipe.verb.imperative.en;

  const templates: readonly Bi[] = [
    {
      es: `¡Prepara ${dishText}! Pon ${reqList}, y luego ${verbEs}.`,
      en: `Make ${dishText}! Add ${reqList}, and then ${verbEn}.`,
    },
    {
      es: `¡Hoy ${recipe.dish.plural ? 'tocan' : 'toca'} ${dishText}! Echa ${reqList}, y al final ${verbEs}.`,
      en: `Let's make ${dishText}! Put in ${reqList}, and then ${verbEn}.`,
    },
    {
      es: `¡A cocinar ${dishText}! Necesito ${reqList}, y luego ${verbEs}.`,
      en: `Time for ${dishText}! I need ${reqList}, and then ${verbEn}.`,
    },
  ];
  return templates[wrapIdx(variant, templates.length)][lang];
}

export function formatPotSummaryEs(
  pot: Record<string, number>,
  pantry: readonly Ingredient[],
): string {
  const entries: string[] = [];
  for (const ing of pantry) {
    const q = pot[ing.id] ?? 0;
    if (q > 0) entries.push(`${ing.emoji} ${quartersBadge(q)}`);
  }
  for (const [id, q] of Object.entries(pot)) {
    if (q <= 0 || pantry.some((i) => i.id === id)) continue;
    const ing = INGREDIENT_BY_ID.get(id);
    entries.push(`${ing?.emoji ?? '🍽️'} ${quartersBadge(q)}`);
  }
  if (entries.length === 0) {
    return '🍲 Toca un ingrediente → 🔪 Corta o 🥣 Echa a la olla';
  }
  return `🍲 Olla: ${entries.join(' · ')}`;
}

export function checkKitchenPot(
  recipe: KitchenRecipe,
  pot: Record<string, number>,
  verbId: VerbId,
  rng?: Rng,
): { ok: true } | { ok: false; reason: Bi; hintEn: string } {
  const choose = <T,>(items: readonly T[]): T => (rng ? pick(rng, items) : items[0]);
  const wanted = new Map(recipe.requirements.map((r) => [r.ingredient.id, r]));

  for (const [id, q] of Object.entries(pot)) {
    if (q <= 0) continue;
    if (!wanted.has(id)) {
      const ing = INGREDIENT_BY_ID.get(id);
      const nameEs = ing ? ing.name.es : id;
      const nameEn = ing ? ing.name.en : id;
      const emoji = ing?.emoji ?? '😜';
      const artEs = ing?.plural
        ? (ing.gender === 'f' ? 'Las' : 'Los')
        : (ing?.gender === 'f' ? 'La' : 'El');
      const verbNoEs = ing?.plural ? 'no van' : 'no va';
      const beEn = ing?.plural ? 'are not in' : 'is not in';
      const subjectEs = ing ? `${artEs} ${nameEs}` : nameEs.charAt(0).toUpperCase() + nameEs.slice(1);
      const isUncountableEn = Boolean(ing && getForms(ing).uncountableEn);
      const subjectEn = ing && !ing.plural && !isUncountableEn
        ? `The ${nameEn}`
        : nameEn.charAt(0).toUpperCase() + nameEn.slice(1);
      return {
        ok: false,
        reason: choose([
          {
            es: `${emoji} ¡Uy! ${subjectEs} ${verbNoEs} en ${dishPhrase(recipe.dish, 'es')}. Usa ↩️ Quitar o 🫧 Vaciar.`,
            en: `${emoji} Oops! ${subjectEn} ${beEn} ${dishPhrase(recipe.dish, 'en')}.`,
          },
          {
            es: `😜 ¡Vaya mezcla! Quitamos ${nameEs} de la olla.`,
            en: `😜 Silly mix! Take the ${nameEn} out of the pot.`,
          },
        ]),
        hintEn: `Remove the ${nameEn}. Only add what the recipe asks for.`,
      };
    }
  }

  for (const req of recipe.requirements) {
    const actual = Math.max(0, Math.round(pot[req.ingredient.id] ?? 0));
    const f = getForms(req.ingredient);
    const targetBadge = quartersBadge(req.targetQuarters);
    const actualBadge = quartersBadge(actual);
    const needVerbEs = req.targetQuarters > 4 ? 'hacen falta' : 'hace falta';
    const isFem = req.ingredient.gender === 'f';

    if (actual === 0) {
      return {
        ok: false,
        reason: {
          es: `${req.ingredient.emoji} ¡Falta ${f.esSg}! Necesitas ${ingredientAmountText(req.ingredient, req.targetQuarters, 'es')}.`,
          en: `${req.ingredient.emoji} Missing ${f.enSg}! We need ${ingredientAmountText(req.ingredient, req.targetQuarters, 'en')}.`,
        },
        hintEn: `Add ${ingredientAmountText(req.ingredient, req.targetQuarters, 'en')}.`,
      };
    }

    if (actual < req.targetQuarters) {
      return {
        ok: false,
        reason: {
          es: `${req.ingredient.emoji} ¡Falta ${f.esSg}! Pusiste ${actualBadge} y ${needVerbEs} ${targetBadge}.`,
          en: `${req.ingredient.emoji} Needs more ${f.enSg}! You put ${actualBadge} and we need ${targetBadge}.`,
        },
        hintEn: `You need ${ingredientAmountText(req.ingredient, req.targetQuarters - actual, 'en')} more.`,
      };
    }

    if (actual > req.targetQuarters) {
      const tooMuchEs = isFem ? 'Demasiada' : 'Demasiado';
      return {
        ok: false,
        reason: {
          es: `${req.ingredient.emoji} ¡${tooMuchEs} ${f.esSg}! Pusiste ${actualBadge} y solo ${needVerbEs} ${targetBadge}.`,
          en: `${req.ingredient.emoji} Too much ${f.enSg}! You put ${actualBadge} and we only need ${targetBadge}.`,
        },
        hintEn: `Too much! We need ${ingredientAmountText(req.ingredient, req.targetQuarters, 'en')}.`,
      };
    }
  }

  if (verbId !== recipe.verb.id) {
    const used = VERBS.find((v) => v.id === verbId);
    return {
      ok: false,
      reason: {
        es: `${used?.emoji ?? '🍳'} ¡Casi! Ese no es el último paso. Prueba a ${recipe.verb.label.es.toLowerCase()}.`,
        en: `${used?.emoji ?? '🍳'} Almost! Try to ${recipe.verb.label.en.toLowerCase()} it instead.`,
      },
      hintEn: `Press ${recipe.verb.label.en} to finish the dish.`,
    };
  }

  return { ok: true };
}
