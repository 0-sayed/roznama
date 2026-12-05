export function googleCalendarHref(appleUrl: string): string {
  return (
    'https://calendar.google.com/calendar/r?cid=' + encodeURIComponent(appleUrl)
  );
}
