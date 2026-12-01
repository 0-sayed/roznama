import { leadTimeLabel, onboardingCopy } from '../preferences/onboarding-copy';
import type { CalendarEvent } from '../calendar/repository';
import type { Target } from './contracts';

export const notificationCopy = {
  brand: 'روزنامة الأنظمة',
  now: 'الآن',
  test: 'أرسل إشعار تجريبي',
  enabled: 'انفعّلت الإشعارات، وبيوصلك كل تذكير في وقته.',
  denied:
    'ما انفعّلت الإشعارات. تقدر تختار التذكير بالبريد، أو تفعّلها بعدين من الإعدادات.',
};

export const setupCopy = {
  title: 'روزنامتك جاهزة',
  lead: 'خطوة أخيرة عشان يوصلك التذكير في وقته.',
  stepOne: 'التطبيق على شاشتك الرئيسية',
  enable: 'اسمح بالإشعارات',
  pushEnabled: 'الإشعارات مفعّلة',
  emailEnabled: 'بنذكّرك على بريدك',
  email: 'أفضّل التذكير بالبريد',
  installTip: onboardingCopy.home.installTip,
  settingsNote: 'تقدر تغيّر طريقة التذكير من الإعدادات متى ما بغيت.',
  open: 'افتح روزنامتي',
  emailToast: 'بنذكّرك على بريدك.',
  emailUnavailable: 'تعذّر تفعيل التذكير بالبريد. جرّب مرة ثانية.',
  sectionLabel: 'تفعيل الإشعارات',
};

export function reminderTarget(event: CalendarEvent, leadDays: number): Target {
  const closing = event.type === 'consultation_close';
  const subject = closing ? 'على نهاية الاستطلاع' : 'على نفاذ';
  return {
    eventId: event.id,
    title: notificationCopy.brand,
    body:
      'تذكير: باقي ' +
      leadTimeLabel(leadDays, closing) +
      ' ' +
      subject +
      ': ' +
      event.title,
  };
}
