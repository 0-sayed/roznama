import { expect, it } from 'vitest';
import { readReminderPresentation } from '../../src/modules/calendar/reminder-read';
import { defaultChoices } from '../../src/modules/preferences/choices';
import { requiredFixture, seedCalendar } from '../fixtures/calendar/seed';
import { installSourceDatabaseHooks, sourceDb } from './helpers/source-db';

installSourceDatabaseHooks();

it('shows a future lead for an authorized parent beyond the card window with delivery off', async () => {
  const today = '2026-12-01';
  const now = new Date('2026-12-01T06:00:00Z');
  const fixture = await seedCalendar(sourceDb, {
    today,
    now,
    scenario: 'populated',
  });
  const parent = requiredFixture(fixture.records.sectorClose);
  const owner = {
    userId: 'fixture-only',
    channel: 'off' as const,
    choices: {
      ...defaultChoices(),
      consultation: { mode: 'all' as const, ids: [] as [] },
      close: [3 as const],
    },
  };
  try {
    const input = { owner, now, window: { from: today, until: '2026-12-02' } };
    const first = await readReminderPresentation(sourceDb, input);
    expect(first.cards).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          eventId: parent.id,
          day: today,
          leadDays: 3,
        }),
      ]),
    );
    const later = await readReminderPresentation(sourceDb, {
      ...input,
      now: new Date(now.getTime() + 1),
    });
    expect(later.cards.some((card) => card.eventId === parent.id)).toBe(false);
    const filtered = await readReminderPresentation(sourceDb, {
      owner: { ...owner, choices: { ...owner.choices, events: ['publish'] } },
      now,
      eventId: parent.id,
    });
    expect(filtered.leads).toEqual([]);
  } finally {
    await fixture.cleanup();
  }
});
