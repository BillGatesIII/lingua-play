import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../shared/rng';
import { generateDynamicQuest, type VillagerSummary } from './questGenerator';
import type { QuestKind } from './questTypes';

const MOCK_VILLAGERS: VillagerSummary[] = [
  { id: 'v1', name: 'Alba', emoji: '🦊', hat: 'cap', glasses: false, badge: 2 },
  { id: 'v2', name: 'Mateo', emoji: '🐻', hat: 'none', glasses: true, badge: 3 },
];

describe('dynamic quest generator', () => {
  const kinds: QuestKind[] = [
    'delivery',
    'treasure-hunt',
    'wild-chameleon',
    'village-mystery',
    'stepping-stones',
    'runaway-sign',
  ];

  it.each(kinds)('generates valid %s quests with Spanish and English prompts', (kind) => {
    const rng = mulberry32(42);
    const q = generateDynamicQuest(rng, 0, MOCK_VILLAGERS, kind);
    expect(q.kind).toBe(kind);
    expect(q.title.es.length).toBeGreaterThan(3);
    expect(q.prompt.es.length).toBeGreaterThan(10);
    expect(q.prompt.en.length).toBeGreaterThan(10);

    if (q.kind === 'stepping-stones') {
      expect(q.choices).toContain(q.answer);
    } else if (q.kind === 'runaway-sign') {
      expect([...q.scrambledLetters].sort().join('')).toBe([...q.wordAnswer].sort().join(''));
    } else if (q.kind === 'delivery') {
      expect(q.qty).toBeGreaterThanOrEqual(2);
    } else if (q.kind === 'wild-chameleon') {
      expect(q.availablePots.length).toBeGreaterThanOrEqual(2);
    }
  });
});
