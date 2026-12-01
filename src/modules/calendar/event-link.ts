export function eventHref(eventId: string) {
  return '/calendar/events/' + encodeURIComponent(eventId);
}

export function calendarEventId(segment: string) {
  const id = segment.replace(/%3a/iu, ':');
  const valid =
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}:(publication|effective|consultation_open|consultation_close)$/u.test(
      id,
    );
  return valid ? id : null;
}
