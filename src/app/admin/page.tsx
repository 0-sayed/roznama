import Link from 'next/link';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { readBackupStatus } from '@/modules/admin/backup-status';
import {
  loadAdminDiagnostics,
  readAdminDiagnostics,
} from '@/modules/admin/diagnostics';
import styles from '@/modules/admin/ui/admin.module.css';
import { ManualFetchForm } from '@/modules/admin/ui/manual-fetch-form';
import { UserInsightsPanel } from '@/modules/admin/ui/user-insights';
import { readUserInsights } from '@/modules/admin/user-insights';
import { requireAdmin } from '@/modules/auth/guards';
import { getDb } from '@/server/db/client';
import { readShellEnv } from '@/server/env/schema';

export const dynamic = 'force-dynamic';

const sourceNames = { uqn: 'أم القرى', istitlaa: 'استطلاع' };
const states = {
  running: 'قيد التشغيل',
  succeeded: 'نجح',
  incomplete: 'غير مكتمل',
  failed: 'فشل',
  interrupted: 'توقف',
  missed: 'فات الموعد',
  late: 'متأخر',
  on_time: 'في الموعد',
};
const issues = {
  invalid_url: 'عنوان المصدر غير صالح',
  http_error: 'خطأ في الاستجابة',
  forbidden: 'رفض المصدر الطلب',
  rate_limited: 'تجاوز حد الطلبات',
  timeout: 'انتهت مهلة الطلب',
  upstream_error: 'تعذر الوصول إلى المصدر',
  body_limit: 'تجاوز حجم البيانات الحد',
  request_limit: 'تجاوز عدد الطلبات الحد',
  malformed: 'بيانات غير صالحة',
  partial: 'بيانات جزئية',
  empty: 'لا توجد بيانات',
  invalid_date: 'تاريخ غير صالح',
  internal: 'خطأ داخلي',
};
const warnings = {
  unknown_taxonomy: 'تصنيف غير معروف',
  unknown_effect: 'تاريخ نفاذ غير مؤكد',
  invalid_date: 'تاريخ غير صالح',
};
const backupFailures = {
  dump: 'استخراج قاعدة البيانات',
  encrypt: 'التشفير',
  verify: 'التحقق من النسخة',
  copy: 'النسخ الخارجي',
  retention: 'حذف النسخ المنتهية',
};
const timeFormat = new Intl.DateTimeFormat('ar-SA-u-ca-gregory', {
  timeZone: 'Asia/Riyadh',
  dateStyle: 'medium',
  timeStyle: 'short',
});
const numberFormat = new Intl.NumberFormat('ar-SA');
const unavailable = 'لا توجد بيانات';

function formatTime(value: Date | string | null) {
  return value ? (
    <time dateTime={new Date(value).toISOString()}>
      {timeFormat.format(new Date(value))}
    </time>
  ) : (
    unavailable
  );
}

function Details({ rows }: { rows: [string, ReactNode, boolean?][] }) {
  return (
    <dl className={styles.details}>
      {rows.map(([label, value, emphasized]) => (
        <div
          className={
            emphasized ? `contents ${styles.keyDetail ?? ''}` : 'contents'
          }
          key={label}
        >
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const title = 'إدارة روزنامة الأنظمة السعودية';
export const metadata = { title: 'الإدارة' };

export default async function AdminPage() {
  if (!(await requireAdmin(await headers()))) notFound();
  const now = new Date();
  const db = getDb(readShellEnv(process.env).databaseUrl);
  const [result, backup, users] = await Promise.all([
    loadAdminDiagnostics(() => readAdminDiagnostics(db, now)),
    readBackupStatus(now),
    loadAdminDiagnostics(() =>
      db.transaction((tx) => readUserInsights(tx, now), {
        isolationLevel: 'repeatable read',
        accessMode: 'read only',
      }),
    ),
  ]);
  const diagnostics = result.state === 'available' ? result.data : null;

  return (
    <main className={styles.page}>
      <Link href="/calendar">التقويم</Link>
      <h1>{title}</h1>
      {result.state === 'failed' && (
        <p role="alert">تعذّرت قراءة تشخيصات التشغيل.</p>
      )}
      <div className={styles.grid}>
        {users.state === 'available' ? (
          <UserInsightsPanel insights={users.data} />
        ) : (
          <p role="alert" className={styles.wide}>
            تعذّرت قراءة إحصاءات المستخدمين.
          </p>
        )}
        {(['uqn', 'istitlaa'] as const).map((source) => {
          const health = diagnostics?.sources.find(
            (row) => row.source === source,
          );
          return (
            <section
              key={source}
              className={styles.panel}
              aria-labelledby={source}
            >
              <h2 id={source}>{sourceNames[source]}</h2>
              {health ? (
                <Details
                  rows={[
                    [
                      'البيانات',
                      !health.lastSuccessAt
                        ? unavailable
                        : health.stale
                          ? 'قديمة'
                          : 'محدثة',
                      true,
                    ],
                    ['آخر جلب ناجح', formatTime(health.lastSuccessAt), true],
                    ['آخر محاولة', formatTime(health.lastAttemptAt)],
                    [
                      'نتيجة المحاولة',
                      health.outcome ? states[health.outcome] : unavailable,
                    ],
                    ['الموعد المجدول', states[health.schedule]],
                    ...(health.blockedUntil && health.blockedUntil > now
                      ? [
                          [
                            'الجلب متوقف حتى',
                            formatTime(health.blockedUntil),
                          ] as [string, string],
                        ]
                      : []),
                    ...(health.issue
                      ? [
                          ['مشكلة الجلب', issues[health.issue]] as [
                            string,
                            string,
                          ],
                        ]
                      : []),
                    ...(health.warnings.length
                      ? [
                          [
                            'تنبيهات',
                            health.warnings
                              .map((code) => warnings[code])
                              .join('، '),
                          ] as [string, string],
                        ]
                      : []),
                    [
                      'تصنيفات غير معروفة',
                      numberFormat.format(health.taxonomy),
                    ],
                    ...(source === 'uqn'
                      ? ([
                          [
                            'تواريخ نفاذ مفقودة',
                            numberFormat.format(health.dates.missing),
                          ],
                          [
                            'تواريخ نفاذ ملتبسة',
                            numberFormat.format(health.dates.ambiguous),
                          ],
                          [
                            'تواريخ نفاذ متعارضة',
                            numberFormat.format(health.dates.disagreement),
                          ],
                        ] as [string, string][])
                      : []),
                  ]}
                />
              ) : (
                result.state === 'available' && <p>{unavailable}</p>
              )}
              <ManualFetchForm source={source} />
            </section>
          );
        })}
        <section className={styles.panel} aria-labelledby="jobs">
          <h2 id="jobs">مهام الإرسال</h2>
          {diagnostics ? (
            <Details
              rows={[
                ['آخر تشغيل', formatTime(diagnostics.dispatch.lastCompletedAt)],
                [
                  'آخر تشغيل ناجح',
                  formatTime(diagnostics.dispatch.lastSuccessAt),
                ],
                [
                  'نتيجة التشغيل',
                  diagnostics.dispatch.outcome
                    ? states[diagnostics.dispatch.outcome]
                    : unavailable,
                ],
                [
                  'الموعد المجدول',
                  diagnostics.dispatch.missed ? states.missed : states.on_time,
                ],
                [
                  'طلبات جلب متأخرة',
                  numberFormat.format(diagnostics.manual.overdue),
                ],
                [
                  'عمليات إرسال فاشلة',
                  numberFormat.format(diagnostics.dispatch.failed),
                ],
                [
                  'عمليات إرسال منتهية',
                  numberFormat.format(diagnostics.dispatch.expired),
                ],
                [
                  'نتائج إرسال غير معروفة',
                  numberFormat.format(diagnostics.dispatch.unknown),
                ],
              ]}
            />
          ) : (
            result.state === 'available' && <p>{unavailable}</p>
          )}
        </section>
        <section className={styles.panel} aria-labelledby="backup">
          <h2 id="backup">النسخ الاحتياطي</h2>
          {backup.state === 'available' ? (
            <Details
              rows={[
                ['آخر محاولة', formatTime(backup.lastAttemptAt)],
                ['آخر نسخة ناجحة', formatTime(backup.lastSuccessAt)],
                ['نتيجة النسخ', states[backup.outcome]],
                [
                  'الموعد المجدول',
                  backup.stale ? states.missed : states.on_time,
                ],
                ...(backup.failure
                  ? [
                      ['مرحلة الفشل', backupFailures[backup.failure]] as [
                        string,
                        string,
                      ],
                    ]
                  : []),
              ]}
            />
          ) : (
            <p>{unavailable}</p>
          )}
        </section>
      </div>
    </main>
  );
}
