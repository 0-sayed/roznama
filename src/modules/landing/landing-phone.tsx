'use client';

import Image from 'next/image';
import { useState } from 'react';
import { PauseIcon, PlayIcon } from '@phosphor-icons/react';

const screens = [
  ['calendar', 'التقويم الشهري مع أقرب موعد'],
  ['event', 'تفاصيل الموعد ومصدره الرسمي'],
  ['reminders', 'إعداد إشعارات المواعيد والتذكير بالبريد'],
  ['settings', 'إعدادات الروزنامة والاشتراك في التقويم'],
] as const;

export function LandingPhone() {
  const [playback, setPlayback] = useState<'auto' | 'paused' | 'playing'>(
    'auto',
  );
  const paused = playback === 'paused';
  return (
    <figure className="landing-phone" data-playback={playback}>
      <div className="landing-phone-frame">
        <div className="landing-phone-screen">
          {screens.map(([name, alt]) => (
            <div key={name} className="landing-phone-slide">
              <Image
                src={`/landing/${name}.webp`}
                alt={alt}
                width={780}
                height={2048}
                unoptimized
              />
            </div>
          ))}
        </div>
      </div>
      <button
        type="button"
        className="landing-phone-control"
        aria-label={paused ? 'تشغيل عرض الشاشات' : 'إيقاف عرض الشاشات'}
        onClick={() => {
          setPlayback((value) => (value === 'paused' ? 'playing' : 'paused'));
        }}
      >
        {paused ? (
          <PlayIcon aria-hidden="true" />
        ) : (
          <PauseIcon aria-hidden="true" />
        )}
      </button>
    </figure>
  );
}
