'use client';

import Link from 'next/link';
import { useState, useSyncExternalStore } from 'react';

const storageKey = 'roznama:calendar-welcome:v1';
const cards = [
  {
    title: 'شوف مواعيدك',
    body: 'تصفّح المواعيد في القائمة أو التقويم الشهري، وافتح المصدر الرسمي من تفاصيل الموعد.',
    href: '#calendar-content',
  },
  {
    title: 'اضبط التذكيرات',
    body: 'اختر البريد أو إشعارات التطبيق. تقدر تثبّت روزنامة الأنظمة من صفحة الإعدادات.',
    href: '/settings?sheet=channel',
  },
  {
    title: 'اربط تقويمك',
    body: 'أضف مواعيد روزنامة لتقويم Apple أو Google.',
    href: '/settings?sheet=subscription',
  },
] as const;

function subscribe(onChange: () => void) {
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener('storage', onChange);
  };
}

function storedDismissal() {
  try {
    return localStorage.getItem(storageKey) === '1';
  } catch {
    return false;
  }
}

export function WelcomeCards({ feedAvailable }: { feedAvailable: boolean }) {
  const [dismissed, setDismissed] = useState(false);
  const hidden = useSyncExternalStore(subscribe, storedDismissal, () => true);
  if (hidden || dismissed) return null;

  function dismiss() {
    try {
      localStorage.setItem(storageKey, '1');
    } catch {
      // Dismiss for this visit when device storage is unavailable.
    }
    setDismissed(true);
    document.getElementById('calendar-content')?.focus();
  }

  return (
    <section
      className="calendar-welcome"
      aria-labelledby="calendar-welcome-title"
    >
      <header className="calendar-welcome-heading">
        <h2 id="calendar-welcome-title">وش تقدر تسوي في روزنامتك؟</h2>
        <button type="button" className="onboarding-link" onClick={dismiss}>
          إخفاء الترحيب
        </button>
      </header>
      <ul className="calendar-welcome-cards" role="list">
        {cards.map(({ title, body, href }) => (
          <li key={href}>
            <h3>
              {href === '/settings?sheet=subscription' && !feedAvailable ? (
                title
              ) : (
                <Link href={href} prefetch={false}>
                  {title}
                </Link>
              )}
            </h3>
            <p>{body}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
