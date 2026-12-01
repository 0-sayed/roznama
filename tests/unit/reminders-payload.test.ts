import { expect, it } from 'vitest';
import {
  buildPushPayload,
  targetHref,
} from '../../src/modules/reminders/payload';

const origin = 'https://app.example.test';
const eventId = '00000000-0000-4000-8000-000000000001:effective';

it('generates an exact trusted link in a byte-limited declarative payload', () => {
  const payload = buildPushPayload(
    origin,
    { eventId, title: 'ا'.repeat(1600), body: 'تنبيه'.repeat(2000) },
    'fixture-1',
  );
  expect(payload).toMatchObject({
    web_push: 8030,
    notification: {
      navigate: origin + '/calendar/events/' + encodeURIComponent(eventId),
      lang: 'ar',
      dir: 'rtl',
    },
  });
  expect(Buffer.byteLength(JSON.stringify(payload))).toBeLessThanOrEqual(3000);
  expect(() => targetHref(origin, '//evil.example.test')).toThrow();
});
