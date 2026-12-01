import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  canContinueBuilder,
  choicesSchema,
  defaultChoices,
  toggleAll,
  toggleChoice,
} from '../../src/modules/preferences/choices';
import {
  consultationSectors,
  gazetteCategories,
} from '../../src/modules/sources/taxonomy';

describe('onboarding choices', () => {
  it('matches every published category slug and sector ID', () => {
    const source = readFileSync('planning/context/business/sources.md', 'utf8');
    const categoryRows = [...source.matchAll(/^\| (.*?) \| `([a-z-]+)` \|$/gm)];
    const sectorRows = source.split('| ID | Sector | ID | Sector |')[1] ?? '';
    const sectors = [
      ...sectorRows.matchAll(/(?:^|\|) (\d+) \| ([^|\n]+?) (?=\|)/gm),
    ];
    expect(
      gazetteCategories.map(({ id, label }) => [label, id]).sort(),
    ).toEqual(categoryRows.map(([, label, id]) => [label, id]).sort());
    expect(
      consultationSectors.map(({ id, label }) => [label, id]).sort(),
    ).toEqual(sectors.map(([, id, label]) => [label, Number(id)]).sort());
    expect(gazetteCategories).toHaveLength(10);
    expect(consultationSectors).toHaveLength(19);
    expect(consultationSectors.at(-1)).toEqual({
      id: 17,
      label: 'الشؤون الخارجية',
    });
  });

  it('sets prototype defaults and returns separate values on every call', () => {
    expect(defaultChoices()).toEqual({
      gazette: {
        mode: 'selected',
        ids: ['rules-and-regulations', 'council-of-ministers-decisions'],
      },
      consultation: { mode: 'selected', ids: [1, 15] },
      events: ['publish', 'effect', 'open', 'close'],
      effect: [7],
      close: [3],
    });
    expect(defaultChoices().events).not.toBe(defaultChoices().events);
  });

  it('switches between all and explicit choices without retaining stale IDs', () => {
    const all = toggleAll(defaultChoices().consultation);
    expect(all).toEqual({ mode: 'all', ids: [] });
    expect(toggleAll(all)).toEqual({ mode: 'selected', ids: [] });
    const one = toggleChoice(all, 17);
    expect(one).toEqual({ mode: 'selected', ids: [17] });
    expect(toggleChoice(one, 17)).toEqual({ mode: 'selected', ids: [] });
  });

  it('requires one source across both groups and one event', () => {
    const empty = { mode: 'selected' as const, ids: [] };
    const all = { mode: 'all' as const, ids: [] as [] };
    const noSources = {
      ...defaultChoices(),
      gazette: empty,
      consultation: empty,
    };
    expect(canContinueBuilder(noSources)).toBe(false);
    expect(canContinueBuilder({ ...noSources, consultation: all })).toBe(true);
    expect(
      canContinueBuilder({ ...noSources, consultation: all, events: [] }),
    ).toBe(false);
    expect(choicesSchema.safeParse(noSources).success).toBe(false);
  });

  it('accepts zero or multiple lead times and rejects malformed choices', () => {
    const choices = defaultChoices();
    expect(
      choicesSchema.safeParse({ ...choices, effect: [], close: [7, 3, 1] })
        .success,
    ).toBe(true);
    for (const invalid of [
      { ...choices, effect: [3] },
      { ...choices, close: [3, 3] },
      { ...choices, events: ['open', 'open'] },
      { ...choices, consultation: { mode: 'selected', ids: [20] } },
      { ...choices, consultation: { mode: 'all', ids: [1] } },
      { ...choices, gazette: { mode: 'selected', ids: ['unknown'] } },
    ]) {
      expect(choicesSchema.safeParse(invalid).success).toBe(false);
    }
  });
});
