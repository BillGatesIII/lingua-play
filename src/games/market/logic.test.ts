import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../shared/rng';
import {
  CUSTOMERS, PRODUCTS, basketMatches, basketMistake, billFor, changeFeedback, checkChange, generateOrder,
  orderSpeech, orderTotal, paySpeech,
} from './logic';

describe('market logic', () => {
  it('always needs change and the numbers add up', () => {
    const rng = mulberry32(1);
    for (let i = 0; i < 5; i++) {
      for (let n = 0; n < 50; n++) {
        const o = generateOrder(rng, i);
        expect(o.total).toBe(orderTotal(o.lines));
        expect(o.discount).toBeGreaterThanOrEqual(0);
        const due = o.total - o.discount;
        expect(due).toBeGreaterThan(0);
        expect(o.paid).toBeGreaterThan(due);
        expect(o.change).toBe(o.paid - due);
      }
    }
  });

  it('scales into richer phrases and coupons across the day', () => {
    const rng = mulberry32(11);
    const pairOrder = generateOrder(rng, 1);
    expect(pairOrder.lines[0].qty).toBe(2);
    expect(orderSpeech(pairOrder, 'en')).toContain('a pair of');
    expect(orderSpeech(pairOrder, 'es')).toContain('un par de');

    const doubleOrder = generateOrder(rng, 2);
    expect(doubleOrder.lines[1].qty).toBe(doubleOrder.lines[0].qty * 2);
    expect(orderSpeech(doubleOrder, 'es')).toContain('el doble de');
    expect(orderSpeech(doubleOrder, 'en')).toContain('twice as many');
  });

  it('billFor picks the next bill above the total', () => {
    expect(billFor(4)).toBe(5);
    expect(billFor(5)).toBe(10);
    expect(billFor(120)).toBe(200);
  });

  it('matches baskets exactly', () => {
    const o = generateOrder(mulberry32(3), 0);
    const ok = Object.fromEntries(o.lines.map((l) => [l.product.id, l.qty]));
    expect(basketMatches(o, ok)).toBe(true);
    expect(basketMatches(o, { ...ok, [o.lines[0].product.id]: o.lines[0].qty + 1 })).toBe(false);
    const other = PRODUCTS.find((p) => !(p.id in ok))!;
    expect(basketMatches(o, { ...ok, [other.id]: 1 })).toBe(false);
  });

  it('checks change', () => {
    const o = generateOrder(mulberry32(5), 0);
    expect(checkChange(o, [o.change])).toBe('exact');
    expect(checkChange(o, [o.change + 1])).toBe('too-much');
    expect(checkChange(o, [o.change - 1])).toBe('too-little');
  });

  it('speaks in both languages and applies every customer personality frame cleanly', () => {
    const o = generateOrder(mulberry32(7), 0);
    expect(orderSpeech(o, 'es')).toContain('Quiero');
    expect(orderSpeech(o, 'en')).toContain('would like');
    for (const c of CUSTOMERS) {
      const es = orderSpeech(o, 'es', c);
      const en = orderSpeech(o, 'en', c);
      expect(es).not.toContain('{list}');
      expect(en).not.toContain('{list}');
      expect(es).toContain(c.greeting.es);
      expect(en).toContain(c.greeting.en);
    }
    const singularOrder = {
      ...o,
      lines: [{ product: PRODUCTS[0], qty: 1, phrase: 'count' as const }],
    };
    for (const c of CUSTOMERS) {
      expect(orderSpeech(singularOrder, 'es', c)).not.toContain('apetecen un ');
    }
    expect(paySpeech(o, 'en', 1)).not.toBe(paySpeech(o, 'en', 0));
    expect(paySpeech(o, 'es', -1)).toContain(String(o.paid));
    const discounted = { ...o, discount: 2 };
    expect(paySpeech(discounted, 'en', 2)).toContain('2-coin coupon');
    expect(paySpeech(discounted, 'es', -1)).toContain('cupón de 2 monedas');
  });

  it('formats grammatical basketMistake and changeFeedback across variants', () => {
    const apple = PRODUCTS.find((p) => p.id === 'apple')!;
    const banana = PRODUCTS.find((p) => p.id === 'banana')!;
    const order = {
      lines: [{ product: banana, qty: 2, phrase: 'count' as const }],
      total: 2,
      discount: 0,
      paid: 5,
      change: 3,
    };
    const quoteSeeds: string[] = [];
    for (let seed = 0; seed < 20; seed++) {
      const m = basketMistake(order, { [apple.id]: 1 }, mulberry32(seed));
      if (m.en.includes('What a funny surprise')) quoteSeeds.push(m.en);
      if (m.es.includes('Qué broma')) expect(m.es).toContain('«¿Manzanas?');
    }
    expect(quoteSeeds.length).toBeGreaterThan(0);
    for (const line of quoteSeeds) expect(line).toContain('"Apples? What a funny surprise!"');

    expect(changeFeedback('too-much').es).toContain('monedas');
    for (let seed = 0; seed < 10; seed++) {
      expect(changeFeedback('too-much', mulberry32(seed)).en).toMatch(/coins|change/);
      expect(changeFeedback('too-little', mulberry32(seed)).en).toMatch(/coins|change/);
    }

    // Feminine products use feminine Spanish agreement when there are too many in the basket
    for (const p of PRODUCTS.filter((item) => item.gender === 'f')) {
      const femOrder = {
        lines: [{ product: p, qty: 1, phrase: 'count' as const }],
        total: p.price,
        discount: 0,
        paid: 5,
        change: 5 - p.price,
      };
      const femMsgs: string[] = [];
      for (let seed = 0; seed < 20; seed++) {
        const msg = basketMistake(femOrder, { [p.id]: 3 }, mulberry32(seed));
        expect(msg.es).not.toMatch(/Cuántos|Se los|tantos/);
        femMsgs.push(msg.es);
      }
      expect(femMsgs.some((m) => /Cuántas|Se las|tantas/.test(m))).toBe(true);
    }

    // Unknown extra keys do not crash basketMistake
    expect(() => basketMistake(order, { unknown_item: 1 }, mulberry32(1))).not.toThrow();

    // Bread is never phrased as "a pair of loaves of bread"
    const pairRng = mulberry32(101);
    for (let n = 0; n < 40; n++) {
      const o = generateOrder(pairRng, 1);
      expect(orderSpeech(o, 'en')).not.toContain('a pair of loaves of bread');
    }
  });
});
