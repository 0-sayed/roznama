import { calendarCopy } from '../calendar/copy';
import { CalendarCellContent } from '../calendar/ui/calendar-cell-content';
import { EventCardContent } from '../calendar/ui/event-card';
import { landingCopy } from './copy';
import { getLandingPreview } from './preview-data';

export function LandingPreview() {
  const { events, monthLabel, weeks } = getLandingPreview();
  return (
    <section className="landing-preview" aria-labelledby="landing-preview">
      <h2 id="landing-preview" className="sr-only">
        {landingCopy.preview.title}
      </h2>
      <div className="landing-preview-agenda">
        {events.map((event) => (
          <article
            key={event.id}
            className="calendar-card"
            data-event-type={event.type}
            aria-label={event.title}
          >
            <span className="landing-sample-label">{event.label}</span>
            <EventCardContent
              card={{
                type: event.type,
                title: event.title,
                changed: false,
                meta: null,
              }}
            />
            <div className="landing-preview-dates">
              <time dateTime={event.day}>{event.gregorian}</time>
              <span className="calendar-hijri">{event.hijri}</span>
              <span className="calendar-meta">{event.source}</span>
            </div>
          </article>
        ))}
      </div>
      <div className="landing-preview-month">
        <table className="calendar-grid">
          <caption>{monthLabel}</caption>
          <thead>
            <tr>
              {calendarCopy.calendar.month.weekdays.map((weekday) => (
                <th key={weekday} scope="col">
                  {weekday}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weeks.map((week) => (
              <tr key={week.find((cell) => cell !== null)?.day}>
                {week.map((cell, index) =>
                  cell ? (
                    <td
                      key={index}
                      data-sample-day={cell.day}
                      data-event-count={cell.eventCount}
                    >
                      <span className="sr-only">
                        {cell.gregorian} · {cell.hijri}
                        {cell.eventCount > 0
                          ? ' · ' +
                            landingCopy.preview.eventCount.replace(
                              '{count}',
                              String(cell.eventCount),
                            )
                          : null}
                      </span>
                      <div className="calendar-cell" aria-hidden="true">
                        <CalendarCellContent
                          gregorianDay={cell.gregorianDay}
                          hijriDay={cell.hijriDay}
                          eventCount={cell.eventCount}
                        />
                      </div>
                    </td>
                  ) : (
                    <td key={index} />
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
