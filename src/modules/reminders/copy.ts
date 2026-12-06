import { leadTimeLabel } from '../preferences/onboarding-copy';
import type { CalendarEvent } from '../calendar/repository';
import type { Target } from './contracts';

export const notificationCopy = {
  brand: 'روزنامة الأنظمة السعودية',
  now: 'الآن',
  test: 'أرسل إشعار تجريبي',
  enabled: 'انفعّلت الإشعارات، وبيوصلك كل تذكير في وقته.',
  beforePrompt:
    'راح يطلب منك المتصفح السماح بإشعارات روزنامة. اختر «سماح» عشان توصلك التذكيرات.',
  denied: 'إشعارات روزنامة موقوفة على هذا الجهاز.',
  permissionHelp: {
    ios: 'افتح الإعدادات ← الإشعارات ← روزنامة، وفعّل «السماح بالإشعارات».',
    android:
      'في Chrome، افتح معلومات الموقع بجانب العنوان ← الأذونات ← الإشعارات، واختر «سماح».',
    safari:
      'في Safari، افتح الإعدادات ← المواقع الإلكترونية ← الإشعارات، واختر «سماح» لروزنامة.',
    desktop:
      'بجانب عنوان الموقع، افتح إعدادات الموقع ← الإشعارات، واختر «سماح». تأكد من تشغيل إشعارات المتصفح في إعدادات الجهاز.',
  },
  needsInstall:
    'على الآيفون والآيباد، افتح روزنامة من الشاشة الرئيسية لتفعيل الإشعارات.',
  unavailable: 'تعذّر تفعيل الإشعارات. جرّب مرة ثانية.',
};

export const setupCopy = {
  title: 'روزنامتك جاهزة',
  lead: 'خطوة أخيرة عشان يوصلك التذكير في وقته.',
  enable: 'اسمح بالإشعارات',
  pushEnabled: 'الإشعارات مفعّلة',
  emailEnabled: 'بنذكّرك على بريدك',
  email: 'أفضّل التذكير بالبريد',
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
