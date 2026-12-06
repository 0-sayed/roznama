import { createHash } from 'node:crypto';
import { calendarEventId, eventHref } from '../calendar/event-link';
import type { Target } from './contracts';

export function targetHref(origin: string, eventId: string | null) {
  if (eventId !== null && calendarEventId(eventId) !== eventId)
    throw new Error('Invalid notification target');
  return new URL(eventId === null ? '/calendar' : eventHref(eventId), origin)
    .href;
}

export function buildPushPayload(
  origin: string,
  target: Target,
  notificationId: string,
) {
  const payload = {
    web_push: 8030,
    notification: {
      title: '',
      body: '',
      lang: 'ar' as const,
      dir: 'rtl' as const,
      tag: createHash('sha256')
        .update(notificationId)
        .digest('base64url')
        .slice(0, 32),
      navigate: targetHref(origin, target.eventId),
      silent: false,
    },
  };
  const fit = (value: string, available: number) => {
    let result = '';
    for (const character of value) {
      const cost = Buffer.byteLength(JSON.stringify(character)) - 2;
      if (cost > available) break;
      available -= cost;
      result += character;
    }
    return result;
  };
  payload.notification.title =
    fit(target.title, 256) || 'روزنامة الأنظمة السعودية';
  payload.notification.body = fit(
    target.body,
    3000 - Buffer.byteLength(JSON.stringify(payload)),
  );
  return payload;
}
