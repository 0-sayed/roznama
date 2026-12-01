import { expect, it } from 'vitest';
import { defaultChoices } from '../../src/modules/preferences/choices';
import { leadSchedule } from '../../src/modules/reminders/schedule';

it('uses Riyadh calendar days without shifting for Friday', () => {
  const event = {
    id: 'a',
    day: '2026-12-05',
    scheduleVersion: 4,
    type: 'consultation_close' as const,
    schedulable: true,
  };
  const choices = { ...defaultChoices(), close: [7, 3, 1] as const };
  const slots = leadSchedule(event, { ...choices, close: [...choices.close] });
  expect(slots.map((slot) => slot.day)).toEqual([
    '2026-11-28',
    '2026-12-02',
    '2026-12-04',
  ]);
  expect(slots.at(-1)).toMatchObject({
    dueAt: new Date('2026-12-04T06:00:00Z'),
    expiresAt: new Date('2026-12-04T21:00:00Z'),
    scheduleVersion: 4,
  });
  expect(
    leadSchedule({ ...event, schedulable: false }, { ...choices, close: [1] }),
  ).toEqual([]);
  expect(
    leadSchedule(
      { ...event, type: 'effective', day: '2027-01-01' },
      { ...choices, close: [], effect: [30, 14, 7, 1] },
    ).map((slot) => slot.day),
  ).toEqual(['2026-12-02', '2026-12-18', '2026-12-25', '2026-12-31']);
});
