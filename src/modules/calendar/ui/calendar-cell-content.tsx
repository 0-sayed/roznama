export function CalendarCellContent({
  gregorianDay,
  hijriDay,
  eventCount,
}: {
  gregorianDay: number;
  hijriDay: number;
  eventCount: number;
}) {
  return (
    <>
      <span className="calendar-cell-gregorian">{gregorianDay}</span>
      <span className="calendar-cell-hijri" aria-hidden="true">
        {hijriDay}
      </span>
      <span className="calendar-cell-dots" aria-hidden="true">
        {Array.from({ length: Math.min(eventCount, 3) }, (_, index) => (
          <span key={index} />
        ))}
      </span>
    </>
  );
}
