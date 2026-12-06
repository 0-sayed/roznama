export const calendarCopy = {
  calendar: {
    title: 'روزنامتي',
    settingsAria: 'إعدادات روزنامتك',
    viewAria: 'طريقة العرض',
    tabsAria: 'الفترة',
    view: {
      list: 'القائمة',
      month: 'الشهر',
    },
    tabs: {
      up: 'القادمة',
      past: 'آخر 30 يوم',
    },
    sourceAria: 'مصدر الأحداث',
    sources: { all: 'الكل', uqn: 'أم القرى', istitlaa: 'استطلاع' },
    noSourceInPeriod: 'ما فيه أحداث من {source} في هذه الفترة.',
    noSourceOnDay: 'ما فيه أحداث من {source} في هذا اليوم.',
    noUpcoming: 'ما فيه أحداث قادمة في اختياراتك الحين.',
    noRecent: 'ما فيه أحداث في آخر 30 يوم.',
    month: {
      prevAria: 'الشهر السابق',
      nextAria: 'الشهر القادم',
      dayWithEventsAria: '{date}، أحداث: {count}',
      weekdays: ['أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'],
      noEvents: 'ما فيه أحداث في هذا اليوم.',
    },
    card: {
      gazetteMeta: 'أم القرى · {category}',
      consultationMeta: 'استطلاع · {category}',
      effectReminder: 'باقي {leadTime} على نفاذ: {title}',
      closingReminder: 'باقي {leadTime} على نهاية استطلاع: {title}',
    },
  },
  empty: {
    title: 'ما فيه أحداث جديدة الحين',
    lead: 'تظهر هنا المواعيد الجديدة حسب اختياراتك.',
    staleLead: 'راجع حالة تحديث المصادر أعلاه.',
    widen: 'وسّع اختياراتك',
  },
  detail: {
    title: 'تفاصيل الحدث',
    allDay: '{date} · طوال اليوم',
    labels: {
      type: 'نوع الحدث',
      source: 'المصدر',
      category: 'نوع الإصدار',
      sector: 'القطاع',
      entity: 'الجهة',
      basis: 'أساس التاريخ',
      effect: 'النفاذ',
      consultationPeriod: 'فترة الاستطلاع',
      reminders: 'التذكيرات',
    },
    sources: {
      uq: 'جريدة أم القرى',
      is: 'منصة استطلاع',
    },
    basisQuote: '«{clause}»',
    effectiveUnknown: 'غير محدد في النص',
    effectiveOnPublication: '{date} (من تاريخ النشر)',
    periodFrom: 'من {date}',
    periodTo: 'إلى {date}',
    reminderLine: 'قبل {leadTime} · {date}',
    disclaimer:
      'المرجع دايماً النص المنشور في المصدر الرسمي؛ الروزنامة أداة متابعة وتذكير.',
    official: {
      uq: 'اقرأ النص الرسمي في أم القرى',
      participate: 'شارك برأيك في منصة استطلاع',
      openProject: 'افتح المشروع في منصة استطلاع',
    },
  },
  eventBadges: {
    publish: 'نشر',
    effect: 'نفاذ',
    open: 'طرح للاستطلاع',
    close: 'انتهاء الاستطلاع',
    reminder: 'تذكير',
  },
  relativeDays: {
    today: 'اليوم',
    tomorrow: 'بكرة',
    yesterday: 'أمس',
    withinTen: 'بعد {days} أيام',
    afterTen: 'بعد {days} يوم',
    pastWithinTen: 'قبل {days} أيام',
    pastAfterTen: 'قبل {days} يوم',
  },
  openCalendar: 'افتح روزنامتي',
} as const;

const typeLabels = {
  publication: calendarCopy.eventBadges.publish,
  effective: calendarCopy.eventBadges.effect,
  consultation_open: calendarCopy.eventBadges.open,
  consultation_close: calendarCopy.eventBadges.close,
  reminder: calendarCopy.eventBadges.reminder,
};

export function eventLabel(type: keyof typeof typeLabels) {
  return typeLabels[type];
}
