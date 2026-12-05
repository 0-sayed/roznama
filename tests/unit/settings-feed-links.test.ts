import { expect, it } from 'vitest';
import { googleCalendarHref } from '../../src/modules/preferences/ui/settings-feed-links';

it('encodes the complete webcal URL as the Google Calendar cid', () => {
  const link = googleCalendarHref(
    'webcal://roznama.example.test/cal/fixture.ics',
  );

  expect(link).toBe(
    'https://calendar.google.com/calendar/r?cid=webcal%3A%2F%2Froznama.example.test%2Fcal%2Ffixture.ics',
  );
});
