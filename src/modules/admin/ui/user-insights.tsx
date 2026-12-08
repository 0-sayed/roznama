import type { UserInsights } from '../user-insights';
import { buildWorldMap, countryName } from '../world-map';
import styles from './admin.module.css';

const numberFormat = new Intl.NumberFormat('ar-SA');
const percentFormat = new Intl.NumberFormat('ar-SA', {
  style: 'percent',
  maximumFractionDigits: 0,
});
const weekFormat = new Intl.DateTimeFormat('ar-SA-u-ca-gregory', {
  timeZone: 'Asia/Riyadh',
  day: 'numeric',
  month: 'short',
});
const unknownCountry = 'غير معروف';

function weekLabel(start: string) {
  return weekFormat.format(new Date(start + 'T12:00:00+03:00'));
}

function Breakdown({ rows }: { rows: [string, number][] }) {
  return (
    <dl className={styles.details}>
      {rows.map(([label, value]) => (
        <div className="contents" key={label}>
          <dt>{label}</dt>
          <dd>{numberFormat.format(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

export function UserInsightsPanel({ insights }: { insights: UserInsights }) {
  const map = buildWorldMap(insights.countries);
  const peak = Math.max(1, ...insights.weekly.map(({ count }) => count));
  const tiles: [string, number][] = [
    ['إجمالي المستخدمين', insights.total],
    ['جدد خلال ٧ أيام', insights.newLast7],
    ['جدد خلال ٣٠ يومًا', insights.newLast30],
    ['نشطون خلال ٧ أيام', insights.activeLast7],
    ['نشطون خلال ٣٠ يومًا', insights.activeLast30],
  ];
  return (
    <section
      className={`${styles.panel ?? ''} ${styles.wide ?? ''}`}
      aria-labelledby="users"
    >
      <h2 id="users">المستخدمون</h2>
      <dl className={styles.tiles}>
        {tiles.map(([label, value]) => (
          <div key={label} className={styles.tile}>
            <dt>{label}</dt>
            <dd>{numberFormat.format(value)}</dd>
          </div>
        ))}
      </dl>

      <div className={styles.insightGrid}>
        <figure className={styles.figure}>
          <figcaption id="users-map-title">المستخدمون حسب الدولة</figcaption>
          <svg
            className={styles.map}
            viewBox={`0 0 ${map.width.toString()} ${map.height.toString()}`}
            role="img"
            aria-labelledby="users-map-title"
          >
            <g className={styles.land}>
              {map.land.map((d, index) => (
                <path key={index} d={d} />
              ))}
            </g>
            <g className={styles.markers}>
              {map.markers.map((marker) => (
                <circle
                  key={marker.country}
                  cx={marker.x}
                  cy={marker.y}
                  r={marker.r}
                >
                  <title>
                    {marker.name + ': ' + numberFormat.format(marker.count)}
                  </title>
                </circle>
              ))}
            </g>
          </svg>
          <p className={styles.attribution}>
            تحديد الدولة من عنوان الاتصال باستخدام بيانات{' '}
            <a href="https://db-ip.com" rel="noreferrer">
              DB-IP
            </a>
            .
          </p>
        </figure>

        <table className={styles.table}>
          <caption>عدد المستخدمين في كل دولة</caption>
          <thead>
            <tr>
              <th scope="col">الدولة</th>
              <th scope="col">المستخدمون</th>
              <th scope="col">النسبة</th>
            </tr>
          </thead>
          <tbody>
            {insights.countries.length ? (
              insights.countries.map(({ country, count }) => (
                <tr key={country ?? 'unknown'}>
                  <th scope="row">
                    {country ? countryName(country) : unknownCountry}
                  </th>
                  <td>{numberFormat.format(count)}</td>
                  <td>
                    {percentFormat.format(count / Math.max(1, insights.total))}
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={3}>لا يوجد مستخدمون بعد.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className={styles.insightGrid}>
        <figure className={styles.figure}>
          <figcaption id="users-weekly-title">
            المستخدمون الجدد أسبوعيًا (آخر ٨ أسابيع)
          </figcaption>
          <ol className={styles.bars} aria-labelledby="users-weekly-title">
            {insights.weekly.map(({ start, count }) => (
              <li
                key={start}
                title={`أسبوع ${weekLabel(start)}: ${numberFormat.format(count)}`}
              >
                <span
                  className={styles.bar}
                  style={{ blockSize: `${((count / peak) * 100).toString()}%` }}
                  aria-hidden="true"
                />
                <span className={styles.visuallyHidden}>
                  {`أسبوع ${weekLabel(start)}: ${numberFormat.format(count)}`}
                </span>
              </li>
            ))}
          </ol>
          <div className={styles.axis} aria-hidden="true">
            <span>{weekLabel(insights.weekly[0]?.start ?? '')}</span>
            <span>
              {weekLabel(
                insights.weekly[insights.weekly.length - 1]?.start ?? '',
              )}
            </span>
          </div>
        </figure>

        <div className={styles.breakdowns}>
          <h3>طريقة الدخول</h3>
          <Breakdown
            rows={[
              ['حساب Google', insights.signIn.google],
              ['رمز البريد', insights.signIn.email],
            ]}
          />
          <h3>طريقة التذكير</h3>
          <Breakdown
            rows={[
              ['إشعارات الجهاز', insights.channels.push],
              ['البريد', insights.channels.email],
              ['متوقفة', insights.channels.off],
              ['لم يكمل الإعداد', insights.channels.none],
            ]}
          />
          <h3>الأجهزة والتقويم</h3>
          <Breakdown
            rows={[
              ['مستخدمون فعّلوا الإشعارات', insights.pushDevices],
              ['اشتراكات التقويم', insights.calendarFeeds],
            ]}
          />
        </div>
      </div>
    </section>
  );
}
